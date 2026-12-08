<?php
/**
 * POST /api/account/phone-verify.php { phone, code } — 인증번호 확인 후 휴대폰 번호 변경 (명세 3-2)
 *  - 세션의 인증 정보(번호·해시·만료·시도 횟수)와 맞아야 한다. 5회 틀리면 그 인증번호는 폐기
 *  - 저장 직전 중복 재검사, DB 고유 키 충돌도 같은 문구
 *  - 성공하면 이전 번호로 안내 문자 1회(문자 제외 계정 제외), 변경 기록
 */
declare(strict_types=1);
require_once __DIR__ . '/_lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') jsonFail('method not allowed', 405);
header('Cache-Control: no-store');

$u = accountRequireMember();
$userId = (int)$u['id'];
$body = jsonBody();
$digits = accountDigits((string)($body['phone'] ?? ''));
$code = trim((string)($body['code'] ?? ''));

$pending = $_SESSION['accountPhoneCode'] ?? null;
if (!is_array($pending) || ($pending['phone'] ?? '') === '') {
    jsonFail('인증번호를 먼저 받아주세요.', 400, ['code' => 'NO_CODE']);
}
if (!hash_equals((string)$pending['phone'], $digits)) {
    jsonFail('인증번호를 받은 번호와 달라요. 인증번호를 다시 받아주세요.', 400, ['code' => 'PHONE_MISMATCH']);
}
if (time() > (int)($pending['expires'] ?? 0)) {
    unset($_SESSION['accountPhoneCode']);
    jsonFail('인증 시간이 지났어요. 인증번호를 다시 받아주세요.', 400, ['code' => 'EXPIRED']);
}
if (!preg_match('/^\d{6}$/', $code) || !password_verify($code, (string)($pending['hash'] ?? ''))) {
    $tries = (int)($pending['tries'] ?? 0) + 1;
    $left = ACCOUNT_CODE_MAX_TRIES - $tries;
    if ($left <= 0) {
        unset($_SESSION['accountPhoneCode']);
        jsonFail('인증번호를 5회 틀려 사용할 수 없어요. 인증번호를 다시 받아주세요.', 400, ['code' => 'TOO_MANY_TRIES', 'triesLeft' => 0]);
    }
    $_SESSION['accountPhoneCode']['tries'] = $tries;
    jsonFail('인증번호가 맞지 않아요. (남은 횟수 ' . $left . '회)', 400, ['code' => 'WRONG_CODE', 'triesLeft' => $left]);
}

$dupMsg = '이미 다른 계정에서 사용 중인 번호예요. 고객센터로 문의해주세요.';
if (accountPhoneInUse($digits, $userId)) {
    unset($_SESSION['accountPhoneCode']);
    jsonFail($dupMsg, 409, ['code' => 'PHONE_IN_USE']);
}

$oldPhone = (string)($u['phone'] ?? '');
$newPhone = formatPhone($digits);
try {
    $stmt = getDB()->prepare("UPDATE users SET phone = ? WHERE id = ? AND status = 'active' AND role = 'user'");
    $stmt->execute([$newPhone, $userId]);
} catch (Throwable $e) {
    if (accountIsDuplicateKey($e)) {
        unset($_SESSION['accountPhoneCode']);
        jsonFail($dupMsg, 409, ['code' => 'PHONE_IN_USE']);
    }
    error_log('[account/phone-verify] ' . $e->getMessage());
    jsonFail('번호를 바꾸지 못했어요. 잠시 후 다시 시도해주세요.', 500);
}
unset($_SESSION['accountPhoneCode']);

accountLogChange($userId, 'phone', $oldPhone, $newPhone, 'member', 'code');

if ($oldPhone !== '' && !isSmsExcludedAccount((string)$u['email'], (string)$u['role'])) {
    accountSendSms($oldPhone,
        '[어울림] 회원님의 휴대폰 번호가 변경되었습니다. 본인이 바꾸지 않았다면 고객센터(' . ACCOUNT_SUPPORT_EMAIL . ')로 바로 알려주세요.',
        '어울림 안내', 'phone-changed-old');
}

jsonOut(['ok' => true, 'phoneMasked' => accountMaskPhone($newPhone)]);
