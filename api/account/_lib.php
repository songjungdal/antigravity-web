<?php
/**
 * 회원정보 수정 공통 (docs/specs/account-edit.md 3장).
 *  - 회원 확인(accountRequireMember): 회원 세션 + users 의 role='user'·status='active'
 *  - 진행 중 신청(accountActiveBookings): 명세 2-3 상태이면서 파티가 아직 시작 전인 예약만 (사용자 결정 2026-12-08 —
 *    솔로파티 참가확정은 파티가 끝나도 상태가 그대로라 상태만 보면 계속 막히기 때문. 삭제·취소된 파티의 예약은 세지 않음)
 *  - 인증번호 발송 제한(accountRate*): 웹 루트 밖 account_sms_rate.json — 같은 회원 60초 1회·하루 5회, 같은 받는 번호 하루 5회 (하루 = 한국 날짜)
 *  - 변경 기록(accountLogChange): 웹 루트 밖 account_changes.json — 휴대폰은 뒤 4자리만
 *  - 문자(accountSendSms): 알리고, 기존 알림 문자와 같은 설정. 기록에는 문자 내용(인증번호)을 남기지 않는다
 * 관리자 회원 관리(api/admin/users.php)도 이 파일의 기록·중복 검사·진행 중 신청 함수를 쓴다.
 */

declare(strict_types=1);
require_once __DIR__ . '/../lib.php';
require_once __DIR__ . '/../db.php';

const ACCOUNT_CODE_TTL = 180;          // 인증번호 유효 3분
const ACCOUNT_CODE_MAX_TRIES = 5;      // 틀리면 최대 5회
const ACCOUNT_RESEND_GAP = 60;         // 같은 회원 60초에 1회
const ACCOUNT_DAILY_PER_MEMBER = 5;    // 같은 회원 하루 5회
const ACCOUNT_DAILY_PER_PHONE = 5;     // 같은 받는 번호 하루 5회
const ACCOUNT_ACTIVE_STATUSES = ['vbank_pending', 'paid_pending_profile', 'pending_approval', 'confirmed', 'cancel_requested'];
const ACCOUNT_MARITAL_VALUES = ['싱글', '돌싱'];
const ACCOUNT_SUPPORT_EMAIL = 'info@thewoollim.com';

/** 숫자만 — "010-1234-5678" → "01012345678" */
function accountDigits(string $phone): string {
    return (string)preg_replace('/\D+/', '', $phone);
}

function accountPhoneValid(string $digits): bool {
    return (bool)preg_match('/^01\d{8,9}$/', $digits);
}

/** 화면용 — 가운데 자리 가림 "010-****-5678" */
function accountMaskPhone(string $phone): string {
    $d = accountDigits($phone);
    if ($d === '') return '';
    if (strlen($d) < 8) return str_repeat('*', max(0, strlen($d) - 4)) . substr($d, -4);
    return substr($d, 0, 3) . '-****-' . substr($d, -4);
}

/** 기록용 — 뒤 4자리만 "***-****-5678" (명세 3-4) */
function accountTail4(string $phone): string {
    $d = accountDigits($phone);
    return $d === '' ? '' : '***-****-' . substr($d, -4);
}

/** 웹 루트 밖 폴더 — 없으면 변경 기능을 쓰지 않는다(503) */
function accountPrivateDir(): string {
    $dir = privateDataDir();
    if ($dir === null) jsonFail('지금은 회원정보를 바꿀 수 없어요. 잠시 후 다시 시도해주세요.', 503);
    return $dir;
}

/** 회원 세션 + 활성 일반 회원 행. 아니면 401/403 */
function accountRequireMember(): array {
    require_once __DIR__ . '/../auth/_session.php';
    requireUser();
    $stmt = getDB()->prepare("
        SELECT id, email, name, gender, phone, marital_status, role, status,
               DATE_FORMAT(birth_date, '%Y-%m-%d') AS birth_date
          FROM users WHERE id = ? LIMIT 1
    ");
    $stmt->execute([currentUserId()]);
    $u = $stmt->fetch();
    if (!$u || (string)$u['status'] !== 'active' || (string)$u['role'] !== 'user'
        || strtolower((string)$u['email']) !== strtolower((string)currentUserEmail())) {
        jsonFail('회원정보를 바꿀 수 없는 계정입니다.', 403);
    }
    return $u;
}

/** 다른 계정(상태 무관 — DB 고유 키가 전체 행 기준)이 이 번호를 쓰는지. 숫자만 비교 (가입 때와 같은 방식) */
function accountPhoneInUse(string $digits, int $exceptUserId): bool {
    $stmt = getDB()->prepare("SELECT id FROM users WHERE REPLACE(REPLACE(phone,'-',''),' ','') = ? AND id <> ? LIMIT 1");
    $stmt->execute([$digits, $exceptUserId]);
    return (bool)$stmt->fetch();
}

/** DB 고유 키 충돌인지 (MySQL 1062 / SQLSTATE 23000) */
function accountIsDuplicateKey(Throwable $e): bool {
    if (!$e instanceof PDOException) return false;
    return (int)($e->errorInfo[1] ?? 0) === 1062 || (string)$e->getCode() === '23000';
}

/**
 * 진행 중인 신청 — 명세 2-3 상태이면서 파티가 아직 시작 전(모집종료·취소가 아님)인 예약 수.
 * 파티 시작 판정은 모집 마감 규칙과 같은 partyRecruitState (참가 구성 파티는 모든 항목의 시작이 지나야 종료).
 */
function accountActiveBookings(string $email): int {
    $file = dataDir() . '/bookings_' . md5(strtolower(trim($email))) . '.json';
    $list = is_file($file) ? json_decode((string)file_get_contents($file), true) : [];
    if (!is_array($list) || !$list) return 0;
    $parties = [];
    foreach ((array)json_decode((string)@file_get_contents(dataDir() . '/parties.json'), true) as $p) {
        if (is_array($p) && isset($p['id'])) $parties[(string)$p['id']] = $p;
    }
    $now = time();
    $n = 0;
    foreach ($list as $b) {
        if (!is_array($b) || !in_array((string)($b['status'] ?? ''), ACCOUNT_ACTIVE_STATUSES, true)) continue;
        $p = $parties[(string)($b['partyId'] ?? '')] ?? null;
        if ($p === null) continue;   // 삭제된 파티
        if (in_array(partyRecruitState($p, $now)['state'], ['ended', 'cancelled'], true)) continue;
        $n++;
    }
    return $n;
}

// ─── 인증번호 발송 제한 ─────────────────────────────────────────────

function accountKstDay(int $ts): string {
    return (new DateTimeImmutable('@' . $ts))->setTimezone(new DateTimeZone('Asia/Seoul'))->format('Y-m-d');
}

/**
 * 발송 제한 검사 + 자리 잡기 (한 번의 잠금 안에서 — 동시에 눌러도 제한을 넘지 않게).
 * 걸리면 [오류 문구, HTTP 코드], 통과하면 null 을 돌려주고 이번 발송을 기록해 둔다.
 * 발송에 실패하면 accountRateRelease 로 기록을 지운다(제한 횟수에 넣지 않음).
 */
function accountRateReserve(int $userId, string $digits, int $now): ?array {
    $result = null;
    withFileLock(accountPrivateDir() . '/account_sms_rate.json', function (array $cur) use ($userId, $digits, $now, &$result): ?array {
        $keep = fn($list) => array_values(array_filter((array)$list, fn($t) => is_int($t) && $t > $now - 2 * 86400));
        $users = [];
        foreach ((array)($cur['users'] ?? []) as $k => $list) { $l = $keep($list); if ($l) $users[(string)$k] = $l; }
        $phones = [];
        foreach ((array)($cur['phones'] ?? []) as $k => $list) { $l = $keep($list); if ($l) $phones[(string)$k] = $l; }
        $u = $users[(string)$userId] ?? [];
        $p = $phones[$digits] ?? [];
        $last = $u ? max($u) : 0;
        $today = accountKstDay($now);
        $sameDay = fn(array $list) => count(array_filter($list, fn($t) => accountKstDay($t) === $today));
        if ($last > 0 && $now - $last < ACCOUNT_RESEND_GAP) {
            $result = ['인증번호는 ' . (ACCOUNT_RESEND_GAP - ($now - $last)) . '초 뒤에 다시 받을 수 있어요.', 429];
            return null;
        }
        if ($sameDay($u) >= ACCOUNT_DAILY_PER_MEMBER || $sameDay($p) >= ACCOUNT_DAILY_PER_PHONE) {
            $result = ['오늘은 더 이상 인증번호를 받을 수 없어요. 내일 다시 시도해주세요.', 429];
            return null;
        }
        $users[(string)$userId][] = $now;
        $phones[$digits][] = $now;
        return ['users' => (object)$users, 'phones' => (object)$phones];
    });
    return $result;
}

/** 발송 실패 — accountRateReserve 가 남긴 이번 기록을 지운다 */
function accountRateRelease(int $userId, string $digits, int $now): void {
    withFileLock(accountPrivateDir() . '/account_sms_rate.json', function (array $cur) use ($userId, $digits, $now): array {
        $drop = function ($list) use ($now) {
            $list = array_values((array)$list);
            $i = array_search($now, $list, true);
            if ($i !== false) array_splice($list, (int)$i, 1);
            return $list;
        };
        $users = (array)($cur['users'] ?? []);
        $phones = (array)($cur['phones'] ?? []);
        if (isset($users[(string)$userId])) $users[(string)$userId] = $drop($users[(string)$userId]);
        if (isset($phones[$digits])) $phones[$digits] = $drop($phones[$digits]);
        return ['users' => (object)array_filter($users), 'phones' => (object)array_filter($phones)];
    });
}

// ─── 변경 기록 (명세 3-4) ───────────────────────────────────────────

/**
 * @param string $field 'phone' | 'marital'
 * @param string $by    'member' 또는 관리자 아이디
 * @param string $via   'code'(인증번호) | 'admin'(관리자)
 */
function accountLogChange(int $userId, string $field, string $old, string $new, string $by, string $via, string $reason = ''): void {
    if ($field === 'phone') { $old = accountTail4($old); $new = accountTail4($new); }
    $row = ['at' => date('c'), 'userId' => $userId, 'field' => $field, 'old' => $old, 'new' => $new, 'by' => $by, 'via' => $via];
    if ($reason !== '') $row['reason'] = $reason;
    withFileLock(accountPrivateDir() . '/account_changes.json', function (array $cur) use ($row): array {
        $list = array_values(array_filter($cur, 'is_array'));
        $list[] = $row;
        if (count($list) > 20000) $list = array_slice($list, -20000);
        return $list;
    });
}

/** 한 회원의 변경 기록 (최신순) */
function accountChangesFor(int $userId): array {
    $dir = privateDataDir();
    if ($dir === null) return [];
    $list = json_decode((string)@file_get_contents($dir . '/account_changes.json'), true);
    if (!is_array($list)) return [];
    $mine = array_values(array_filter($list, fn($r) => is_array($r) && (int)($r['userId'] ?? 0) === $userId));
    return array_reverse($mine);
}

// ─── 문자 ───────────────────────────────────────────────────────────

/**
 * 알리고 문자 1건 — 성공이면 true. 예외를 던지지 않는다.
 * 기록(_account_sms.log)에는 받는 번호 뒤 4자리와 결과만 남기고 문자 내용(인증번호)은 남기지 않는다.
 */
function accountSendSms(string $phone, string $msg, string $title, string $tag): bool {
    $digits = accountDigits($phone);
    $log = function (string $result, string $detail) use ($tag, $digits) {
        @file_put_contents(dataDir() . '/_account_sms.log',
            sprintf("[%s] %s %s to=%s %s\n", date('c'), $tag, $result, accountTail4($digits), $detail), FILE_APPEND);
    };
    try {
        if (!accountPhoneValid($digits)) { $log('skip', 'invalid phone'); return false; }
        $cfgPath = __DIR__ . '/../auth/sms-config.php';
        if (!is_file($cfgPath)) { $log('error', 'sms-config.php missing'); return false; }
        $cfg = require $cfgPath;
        $type = strlen($msg) > 90 ? 'LMS' : 'SMS';
        $params = [
            'key' => $cfg['apikey'], 'user_id' => $cfg['userid'], 'sender' => preg_replace('/\D+/', '', (string)$cfg['sender']),
            'receiver' => $digits, 'msg' => $msg, 'msg_type' => $type, 'testmode_yn' => 'N',
        ];
        if ($type === 'LMS') $params['title'] = $title;
        $ch = curl_init('https://apis.aligo.in/send/');
        curl_setopt_array($ch, [
            CURLOPT_POST => true, CURLOPT_POSTFIELDS => http_build_query($params), CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15, CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded'],
        ]);
        $body = curl_exec($ch);
        $http = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $j = is_string($body) ? (json_decode($body, true) ?: []) : [];
        $ok = (string)($j['result_code'] ?? '') === '1';
        $log($ok ? 'sent' : 'fail', sprintf('type=%s http=%d code=%s', $type, $http, (string)($j['result_code'] ?? '')));
        return $ok;
    } catch (Throwable $e) {
        $log('error', substr($e->getMessage(), 0, 120));
        return false;
    }
}
