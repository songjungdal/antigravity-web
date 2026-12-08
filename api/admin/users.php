<?php
/**
 * 관리자 회원 관리.
 *
 * GET  → { ok: true, users: [...] }
 *  · DB 활성 회원 전체 (id, email, name, gender, phone, mbti, birth_date, marital_status,
 *    location, job, interests, idealType, sns_provider, role, created_at)
 *  · 휴대폰 번호 자동 하이픈 포맷팅 (lib.formatPhone)
 *
 * POST { action: 'delete', email } → { ok: true }
 *  · 관리자 전용 — 일반 admin 계정은 삭제하지 않음
 *  · users.status='withdrawn', 익명화 + 관련 파일(bookings/cart/profile JSON) 정리
 *
 * POST { action: 'detail', email } → { ok, activeBookings, changes: [...] }
 *  · [정보 수정] 창 — 진행 중 신청 수(회원 화면과 같은 기준)와 회원정보 변경 기록 (docs/specs/account-edit.md 4장)
 *
 * POST { action: 'update', email, phone?, maritalStatus?, reason, notify } → { ok, changed: [...] }
 *  · 휴대폰(형식·중복 검사)·혼인여부 변경. 사유 필수(50자). 진행 중 신청이 있어도 관리자는 저장 가능
 *  · notify=true 이고 휴대폰이 바뀌면 새 번호로 안내 문자 1회 (문자 제외 계정 제외)
 *  · 변경 기록(account_changes.json)·관리자 활동 로그 — 휴대폰은 뒤 4자리만
 */

declare(strict_types=1);
require_once __DIR__ . '/../lib.php';
require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/_session.php';
jsonHeaders();
adminRequire();

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    try {
        $pdo = getDB();
        $stmt = $pdo->query("
            SELECT id, email, name, gender, phone, mbti, location, job, interests,
                   ideal_type AS idealType, marital_status,
                   DATE_FORMAT(birth_date, '%Y-%m-%d') AS birth_date,
                   sns_provider, role, status,
                   DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
            FROM users
            WHERE status = 'active'
            ORDER BY id DESC
        ");
        $users = $stmt->fetchAll();
    } catch (Throwable $e) {
        error_log('[admin/users GET] ' . $e->getMessage());
        echo json_encode(['ok' => false, 'users' => []]); exit;
    }

    foreach ($users as &$u) {
        $u['phone'] = $u['phone'] !== null ? formatPhone((string)$u['phone']) : '';
    }
    unset($u);

    echo json_encode(['ok' => true, 'users' => $users], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($method === 'POST') {
    $body   = jsonBody();
    $action = (string)($body['action'] ?? '');
    $email  = normalizeEmail((string)($body['email'] ?? ''));

    if ($action === 'detail' || $action === 'update') {
        if ($email === '') jsonFail('email required');
        adminUserEdit($action, $email, $body);
    }
    if ($action !== 'delete') jsonFail('unknown action');
    if ($email === '') jsonFail('email required');

    try {
        $pdo  = getDB();
        $stmt = $pdo->prepare("SELECT id, role FROM users WHERE email = ? LIMIT 1");
        $stmt->execute([$email]);
        $u = $stmt->fetch();
        if (!$u) jsonFail('회원을 찾을 수 없습니다.', 404);
        if ($u['role'] === 'admin') jsonFail('관리자 계정은 삭제할 수 없습니다.', 403);

        $userId    = (int)$u['id'];
        $anonEmail = 'deleted_' . $userId . '_' . bin2hex(random_bytes(4)) . '@withdrawn.local';

        $stmt = $pdo->prepare("
            UPDATE users
               SET status='withdrawn', withdrawn_at=NOW(),
                   name='탈퇴회원', nickname=NULL, phone=NULL,
                   sns_user_id=NULL, sns_access_token=NULL,
                   email=?
             WHERE id=?
        ");
        $stmt->execute([$anonEmail, $userId]);

        // 관련 파일 정리 (best-effort)
        $dir  = dataDir();
        $hash = md5($email);
        @unlink($dir . '/bookings_' . $hash . '.json');
        @unlink($dir . '/cart_'     . $hash . '.json');
        @unlink($dir . '/profile_'  . $hash . '.json');
        // 사진 심사·직업 인증 파일과 기록 삭제 (보관 기간: 탈퇴 시까지, docs/specs/photo-job-verification.md 3-5)
        require_once __DIR__ . '/../verification/_lib.php';
        verifyDeleteUser($userId);

        @file_put_contents(
            $dir . '/_admin_user_deletions.log',
            sprintf("[%s] adminId=%s userId=%d originalEmail=%s\n",
                date('c'), $_SESSION['adminId'] ?? '?', $userId, $email),
            FILE_APPEND
        );

        logAdminActivity('delete', 'user', $email, "회원 삭제 (익명화) — userId={$userId}", null, null);
    } catch (Throwable $e) {
        error_log('[admin/users POST] ' . $e->getMessage());
        jsonFail('처리 중 오류', 500);
    }

    jsonOut(['ok' => true]);
}

jsonFail('method not allowed', 405);

/** [정보 수정] 창 — detail(기록·진행 중 신청) / update(휴대폰·혼인여부 변경). 응답 후 종료 */
function adminUserEdit(string $action, string $email, array $body): void {
    require_once __DIR__ . '/../account/_lib.php';
    $pdo = getDB();
    $stmt = $pdo->prepare("SELECT id, email, phone, marital_status, role, status FROM users WHERE email = ? LIMIT 1");
    $stmt->execute([$email]);
    $u = $stmt->fetch();
    if (!$u || (string)$u['status'] !== 'active') jsonFail('회원을 찾을 수 없습니다.', 404);
    $userId = (int)$u['id'];

    if ($action === 'detail') {
        jsonOut(['ok' => true, 'activeBookings' => accountActiveBookings($email), 'changes' => accountChangesFor($userId)]);
    }

    if ((string)$u['role'] !== 'user') jsonFail('관리자 계정은 여기서 바꿀 수 없습니다.', 403);
    $reason = trim((string)($body['reason'] ?? ''));
    if ($reason === '') jsonFail('변경 사유를 입력해주세요.');
    if (mb_strlen($reason) > 50) jsonFail('변경 사유는 50자 이내로 입력해주세요.');
    $notify = !empty($body['notify']);

    $oldPhone = (string)($u['phone'] ?? '');
    $newPhone = null;
    if (array_key_exists('phone', $body) && trim((string)$body['phone']) !== '') {
        $digits = accountDigits((string)$body['phone']);
        if (!accountPhoneValid($digits)) jsonFail('휴대폰 번호를 확인해주세요. (01로 시작하는 10~11자리)');
        if ($digits !== accountDigits($oldPhone)) {
            if (accountPhoneInUse($digits, $userId)) jsonFail('이미 다른 계정에서 사용 중인 번호예요.', 409, ['code' => 'PHONE_IN_USE']);
            $newPhone = formatPhone($digits);
        }
    }
    $oldMarital = (string)($u['marital_status'] ?? '');
    $newMarital = null;
    if (array_key_exists('maritalStatus', $body) && trim((string)$body['maritalStatus']) !== '') {
        $m = trim((string)$body['maritalStatus']);
        if (!in_array($m, ACCOUNT_MARITAL_VALUES, true)) jsonFail('혼인여부는 싱글 또는 돌싱만 고를 수 있어요.');
        if ($m !== $oldMarital) $newMarital = $m;
    }
    if ($newPhone === null && $newMarital === null) jsonFail('바뀐 내용이 없어요.');
    accountPrivateDir();   // 기록 폴더가 없으면 바꾸지 않는다

    $sets = []; $args = [];
    if ($newPhone !== null)   { $sets[] = 'phone = ?';          $args[] = $newPhone; }
    if ($newMarital !== null) { $sets[] = 'marital_status = ?'; $args[] = $newMarital; }
    $args[] = $userId;
    try {
        $pdo->prepare('UPDATE users SET ' . implode(', ', $sets) . " WHERE id = ? AND status = 'active' AND role = 'user'")->execute($args);
    } catch (Throwable $e) {
        if (accountIsDuplicateKey($e)) jsonFail('이미 다른 계정에서 사용 중인 번호예요.', 409, ['code' => 'PHONE_IN_USE']);
        error_log('[admin/users update] ' . $e->getMessage());
        jsonFail('처리 중 오류', 500);
    }

    $adminId = (string)($_SESSION['adminId'] ?? '?');
    $changed = []; $before = []; $after = [];
    if ($newPhone !== null) {
        accountLogChange($userId, 'phone', $oldPhone, $newPhone, $adminId, 'admin', $reason);
        $changed[] = 'phone';
        $before['phone'] = accountTail4($oldPhone);
        $after['phone'] = accountTail4($newPhone);
    }
    if ($newMarital !== null) {
        accountLogChange($userId, 'marital', $oldMarital, $newMarital, $adminId, 'admin', $reason);
        $changed[] = 'marital';
        $before['maritalStatus'] = $oldMarital;
        $after['maritalStatus'] = $newMarital;
    }
    $labels = array_map(fn($f) => $f === 'phone' ? '휴대폰' : '혼인여부', $changed);
    logAdminActivity('update', 'user', $email, '회원정보 수정(' . implode('·', $labels) . ') — 사유: ' . $reason, $before, $after);

    $sms = 'none';
    if ($newPhone !== null && $notify) {
        if (isSmsExcludedAccount($email, (string)$u['role'])) $sms = 'excluded';
        else $sms = accountSendSms($newPhone, '[어울림] 요청하신 휴대폰 번호 변경이 완료되었습니다.', '어울림 안내', 'admin-phone-changed') ? 'sent' : 'failed';
    }
    jsonOut(['ok' => true, 'changed' => $changed, 'sms' => $sms]);
}
