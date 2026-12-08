<?php
/**
 * GET /api/account/me.php — 회원정보 수정 화면 값 (docs/specs/account-edit.md 2-1, 3장)
 * → { ok, name, gender, birthDate, email, phoneMasked, maritalStatus, activeBookings, maritalLocked }
 */
declare(strict_types=1);
require_once __DIR__ . '/_lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') jsonFail('method not allowed', 405);
header('Cache-Control: no-store');

$u = accountRequireMember();
$active = accountActiveBookings((string)$u['email']);
$ms = (string)($u['marital_status'] ?? '');

jsonOut([
    'ok'             => true,
    'name'           => (string)($u['name'] ?? ''),
    'gender'         => (string)($u['gender'] ?? ''),
    'birthDate'      => (string)($u['birth_date'] ?? ''),
    'email'          => (string)$u['email'],
    'phoneMasked'    => accountMaskPhone((string)($u['phone'] ?? '')),
    'maritalStatus'  => in_array($ms, ACCOUNT_MARITAL_VALUES, true) ? $ms : '',
    'activeBookings' => $active,
    'maritalLocked'  => $active > 0,
]);
