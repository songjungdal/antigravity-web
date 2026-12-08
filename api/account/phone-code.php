<?php
/**
 * POST /api/account/phone-code.php { phone } — 새 번호로 휴대폰 변경 인증번호 발송 (명세 3-1)
 *  순서: 형식 → 지금 번호와 같은지 → 다른 계정이 쓰는지 → 발송 제한 → 발송
 *  인증번호는 세션에 해시로만 둔다. 테스트 회원은 실제로 보내지 않고 응답에 testCode 를 담는다.
 *  발송에 실패하면 제한 횟수에 넣지 않는다.
 */
declare(strict_types=1);
require_once __DIR__ . '/_lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') jsonFail('method not allowed', 405);
header('Cache-Control: no-store');

$u = accountRequireMember();
$userId = (int)$u['id'];
$body = jsonBody();
$digits = accountDigits((string)($body['phone'] ?? ''));

if (!accountPhoneValid($digits)) jsonFail('휴대폰 번호를 확인해주세요. (01로 시작하는 10~11자리)');
if ($digits === accountDigits((string)($u['phone'] ?? ''))) jsonFail('지금 사용 중인 번호예요.');
if (accountPhoneInUse($digits, $userId)) jsonFail('이미 다른 계정에서 사용 중인 번호예요. 고객센터로 문의해주세요.', 409, ['code' => 'PHONE_IN_USE']);

$now = time();
$limited = accountRateReserve($userId, $digits, $now);
if ($limited !== null) jsonFail($limited[0], $limited[1], ['code' => 'RATE_LIMITED']);

$code = sprintf('%06d', random_int(0, 999999));
$isTest = isTestUser((string)$u['email']);
if (!$isTest) {
    $msg = '[어울림] 휴대폰 번호 변경 인증번호는 [' . $code . ']입니다. 3분 안에 입력해주세요.';
    if (!accountSendSms($digits, $msg, '어울림 인증번호', 'phone-code')) {
        accountRateRelease($userId, $digits, $now);
        jsonFail('문자를 보내지 못했어요. 잠시 후 다시 시도해주세요.', 502, ['code' => 'SEND_FAILED']);
    }
}
$_SESSION['accountPhoneCode'] = [
    'phone'   => $digits,
    'hash'    => password_hash($code, PASSWORD_DEFAULT),
    'expires' => $now + ACCOUNT_CODE_TTL,
    'tries'   => 0,
];

$out = ['ok' => true, 'expiresIn' => ACCOUNT_CODE_TTL, 'resendIn' => ACCOUNT_RESEND_GAP];
if ($isTest) $out['testCode'] = $code;
jsonOut($out);
