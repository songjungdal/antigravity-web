<?php
/**
 * POST /api/account/marital.php { maritalStatus } — 혼인여부 변경 (명세 3-3)
 *  - 싱글/돌싱만. 지금 값과 같으면 그대로 성공
 *  - 진행 중인 신청(명세 2-3 상태 + 파티 시작 전)이 있으면 409 HAS_ACTIVE_BOOKING
 */
declare(strict_types=1);
require_once __DIR__ . '/_lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') jsonFail('method not allowed', 405);
header('Cache-Control: no-store');

$u = accountRequireMember();
$userId = (int)$u['id'];
$value = trim((string)(jsonBody()['maritalStatus'] ?? ''));
if (!in_array($value, ACCOUNT_MARITAL_VALUES, true)) jsonFail('혼인여부를 선택해주세요.');

$cur = (string)($u['marital_status'] ?? '');
if ($cur === $value) jsonOut(['ok' => true, 'maritalStatus' => $value, 'changed' => false]);

if (accountActiveBookings((string)$u['email']) > 0) {
    jsonFail('진행 중인 파티 신청이 있어 지금은 바꿀 수 없어요. 신청한 파티가 끝난 뒤 바꾸시거나 고객센터로 문의해주세요.', 409, ['code' => 'HAS_ACTIVE_BOOKING']);
}

$stmt = getDB()->prepare("UPDATE users SET marital_status = ? WHERE id = ? AND status = 'active' AND role = 'user'");
$stmt->execute([$value, $userId]);
accountLogChange($userId, 'marital', $cur, $value, 'member', 'code');

jsonOut(['ok' => true, 'maritalStatus' => $value, 'changed' => true]);
