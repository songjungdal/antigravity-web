<?php
/**
 * 일반 회원가입 (이메일/비밀번호 + 다날 본인인증 완료 필수).
 *
 * POST { email, password, phone } → { ok: true }
 *  - 비밀번호 8자 이상
 *  - 이메일 형식, 테스트 회원 이메일(a1~a20·b1~b20@naver.com — api/lib.php isTestUser)은 가입 불가
 *  - 이름/성별/생년월일은 클라이언트가 보내도 무시 — verify-identity.php 가
 *    세션에 저장한 검증값만 신뢰 (본인인증을 우회해 임의 값으로 가입하는 것을 차단)
 *  - 연락처(phone): 본인인증 결과에 휴대폰 번호가 있으면(verifiedIdentity.phone, 다날 추가 계약 시)
 *    그 번호만 사용하고 클라이언트가 보낸 phone 은 무시. 번호가 없으면 예전처럼 폼 입력값 사용(형식만 서버 검증)
 *
 * 사전조건:
 *  - 동일 브라우저 세션에서 verify-identity.php 성공해 verifiedIdentity 존재 + 30분 이내
 *  - 만 19세 미만은 verify-identity.php 단계에서 이미 차단되지만, 방어적으로 재검증
 *
 * 처리:
 *  1) DB 중복 검사 (email/phone)
 *  2) bcrypt 해싱
 *  3) users 테이블 INSERT (본인인증 검증된 이름/성별/생년월일 + 본인인증 번호 또는 폼 입력 연락처)
 *  4) WOOLLIM_USER 세션 발급 → 메인 진입 시 AuthContext 자동 인지
 *  5) 사용한 verifiedIdentity 세션 정리
 *
 * 실패: 400 / 401 / 403 / 409 / 500 + { ok:false, error }
 */

declare(strict_types=1);
require_once __DIR__ . '/lib.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth/_session.php';
jsonHeaders();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') jsonFail('method not allowed', 405);

$body     = jsonBody();
$email    = normalizeEmail((string)($body['email']    ?? ''));
$password = (string)            ($body['password'] ?? '');
$phone    = preg_replace('/\D+/', '', (string)($body['phone'] ?? ''));

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) jsonFail('이메일 형식이 올바르지 않습니다.');
// 테스트 회원 이메일은 관리자 [테스트 회원 만들기](api/admin/test-users.php)로만 만든다.
// 일반 가입으로 만들어지면 그 회원에게는 알림 문자가 하나도 나가지 않고 프로필 핵심 5종 잠금도 풀린다.
if (isTestUser($email)) jsonFail('사용할 수 없는 이메일입니다. 다른 이메일을 입력해주세요.');
if (strlen($password) < 8)                      jsonFail('비밀번호는 8자 이상이어야 합니다.');

// 다날 본인인증 검증 (세션 + 30분) — 이름/성별/생년월일의 유일한 출처
$verified = $_SESSION['verifiedIdentity']   ?? null;
$vAt      = (int)($_SESSION['verifiedIdentityAt'] ?? 0);
if (!is_array($verified) || $vAt === 0 || (time() - $vAt) > 1800) {
    jsonFail('본인인증을 먼저 완료해주세요.', 401);
}

// 본인인증한 휴대폰 번호가 있으면 그 번호로 고정(폼 값 무시), 없으면 폼 입력값
$verifiedPhone = preg_replace('/\D+/', '', (string)($verified['phone'] ?? ''));
if ($verifiedPhone !== '') $phone = $verifiedPhone;
if (!preg_match('/^01\d{8,9}$/', (string)$phone)) jsonFail('휴대폰 번호 형식이 올바르지 않습니다.');

$name      = trim((string)($verified['name']      ?? ''));
$gender    = (string)      ($verified['gender']    ?? '');
$birthDate = (string)      ($verified['birthDate'] ?? '');

if ($name === '' || $gender === '' || $birthDate === '') {
    jsonFail('본인인증 정보가 올바르지 않습니다. 본인인증을 다시 진행해주세요.', 401);
}

// canonical 저장 형식: 하이픈 포함 (관리자 페이지 표시용 일관성)
$phoneCanonical = formatPhone((string)$phone);

// 방어적 재검증 — verify-identity.php 에서 이미 차단되지만 우회 경로 원천 차단
if (calcAgeFromBirthDate($birthDate) < 19) {
    jsonFail('어울림 서비스는 만 19세 이상 성인만 이용 가능합니다.', 403);
}

try {
    $pdo = getDB();

    // 중복 검사 — UNIQUE 제약으로 race도 방어되지만 친절한 메시지 위해 선검사
    $stmt = $pdo->prepare("SELECT id FROM users WHERE email = ? LIMIT 1");
    $stmt->execute([$email]);
    if ($stmt->fetch()) jsonFail('이미 가입된 이메일입니다.', 409);

    $stmt = $pdo->prepare("SELECT id FROM users WHERE REPLACE(REPLACE(phone,'-',''),' ','') = ? LIMIT 1");
    $stmt->execute([$phone]);
    if ($stmt->fetch()) jsonFail('이미 가입된 휴대폰 번호입니다.', 409);

    $hash = password_hash($password, PASSWORD_BCRYPT);
    $stmt = $pdo->prepare("
        INSERT INTO users (email, password_hash, name, phone, gender, birth_date, marital_status, status, role)
        VALUES (?, ?, ?, ?, ?, ?, '', 'active', 'user')
    ");
    $stmt->execute([$email, $hash, $name, $phoneCanonical, $gender, $birthDate]);
    $userId = (int)$pdo->lastInsertId();
} catch (PDOException $e) {
    if ((int)$e->errorInfo[1] === 1062) {
        jsonFail('이미 가입된 정보가 있습니다.', 409);
    }
    error_log('[register] ' . $e->getMessage());
    jsonFail('가입 처리 중 오류가 발생했습니다.', 500);
}

// 세션 발급
loginUserSession($userId, $email);

// 인증 정보 정리
unset($_SESSION['verifiedIdentity'], $_SESSION['verifiedIdentityAt']);

@file_put_contents(
    dataDir() . '/_register.log',
    sprintf("[%s] OK userId=%d email=%s phone=%s ip=%s\n",
        date('c'), $userId, $email, $phone, $_SERVER['REMOTE_ADDR'] ?? '-'),
    FILE_APPEND
);

jsonOut(['ok' => true, 'email' => $email]);
