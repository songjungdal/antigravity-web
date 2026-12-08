"use client";

/**
 * 관리자 [회원 관리] — [정보 수정] 창 (docs/specs/account-edit.md 4장, 서버: api/admin/users.php action detail·update)
 *  - 보기: 이름·성별·생년월일·이메일
 *  - 휴대폰 번호(형식·중복 검사는 서버), 혼인여부(진행 중 신청이 있으면 경고만 — 관리자는 저장 가능)
 *  - 변경 사유 필수(50자), [변경 안내 문자 보내기] 기본 켬 — 휴대폰이 바뀔 때만 새 번호로 1회
 *  - 아래에 이 회원의 변경 기록(휴대폰은 뒤 4자리만)
 */

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { formatKST } from "../../lib/datetime";

export type EditableMember = {
  email: string; name: string; gender: string; birth_date: string; phone: string; marital_status?: string;
};

type Change = { at: string; field: "phone" | "marital"; old: string; new: string; by: string; via: string; reason?: string };

const API = "/api/admin/users.php";
const REASON_MAX = 50;

async function post(body: Record<string, unknown>) {
  try {
    const res = await fetch(API, {
      method: "POST", credentials: "include", cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await res.json().catch(() => null)) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

const normMarital = (v?: string) => (v === "싱글" || v === "돌싱" ? v : "");

export default function MemberEditModal({ member, onClose, onSaved }: {
  member: EditableMember;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [phone, setPhone] = useState(member.phone || "");
  const [marital, setMarital] = useState<string>(normMarital(member.marital_status));
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<{ activeBookings: number; changes: Change[] } | null>(null);
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    let alive = true;
    void post({ action: "detail", email: member.email }).then(d => {
      if (!alive) return;
      if (d?.ok) setDetail({ activeBookings: Number(d.activeBookings) || 0, changes: Array.isArray(d.changes) ? (d.changes as Change[]) : [] });
      else setDetailError(String(d?.error || "변경 기록을 불러오지 못했습니다."));
    });
    return () => { alive = false; };
  }, [member.email]);

  const phoneDigits = phone.replace(/\D/g, "");
  const phoneChanged = phoneDigits !== "" && phoneDigits !== (member.phone || "").replace(/\D/g, "");
  const maritalChanged = marital !== "" && marital !== normMarital(member.marital_status);
  const active = detail?.activeBookings ?? 0;

  const save = async () => {
    if (saving) return;
    setError("");
    if (!phoneChanged && !maritalChanged) { setError("바뀐 내용이 없어요."); return; }
    if (phoneChanged && !/^01\d{8,9}$/.test(phoneDigits)) { setError("휴대폰 번호를 확인해주세요. (01로 시작하는 10~11자리)"); return; }
    if (!reason.trim()) { setError("변경 사유를 입력해주세요."); return; }
    setSaving(true);
    const d = await post({
      action: "update", email: member.email,
      ...(phoneChanged ? { phone: phoneDigits } : {}),
      ...(maritalChanged ? { maritalStatus: marital } : {}),
      reason: reason.trim(), notify,
    });
    setSaving(false);
    if (!d?.ok) { setError(String(d?.error || "저장하지 못했습니다.")); return; }
    const sms = d.sms === "sent" ? "\n새 번호로 안내 문자를 보냈습니다."
      : d.sms === "failed" ? "\n안내 문자 발송에 실패했습니다."
      : d.sms === "excluded" ? "\n문자 제외 계정이라 안내 문자를 보내지 않았습니다." : "";
    alert(`회원정보를 수정했습니다.${sms}`);
    await onSaved();
    onClose();
  };

  const input = "w-full min-h-11 md:min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-base md:text-sm outline-none focus:border-brand-point focus:ring-2 focus:ring-brand-point/30";

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 md:items-center md:p-4" role="dialog" aria-modal="true" aria-labelledby="member-edit-title" data-testid="member-edit-modal">
      <div className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white md:max-w-lg md:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h3 id="member-edit-title" className="text-lg font-black">회원 정보 수정</h3>
          <button type="button" onClick={onClose} disabled={saving} className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100" aria-label="닫기"><X size={20} /></button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-xl bg-gray-50 px-4 py-3 text-sm">
            <dt className="text-gray-500">이름</dt><dd className="font-bold">{member.name || "-"}</dd>
            <dt className="text-gray-500">성별</dt><dd className="font-bold">{member.gender || "-"}</dd>
            <dt className="text-gray-500">생년월일</dt><dd className="font-bold">{member.birth_date || "-"}</dd>
            <dt className="text-gray-500">이메일</dt><dd className="break-all font-bold">{member.email}</dd>
          </dl>

          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-gray-700">휴대폰 번호</span>
            <input type="tel" inputMode="numeric" value={phone} onChange={e => setPhone(e.target.value.replace(/[^\d-]/g, ""))} maxLength={13} className={input} data-testid="admin-phone" />
          </label>

          <div>
            <span className="mb-1.5 block text-sm font-bold text-gray-700">혼인여부</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="혼인여부">
              {["싱글", "돌싱"].map(v => (
                <button key={v} type="button" role="radio" aria-checked={marital === v} onClick={() => setMarital(v)} data-testid={`admin-marital-${v}`}
                  className={`min-h-11 md:min-h-10 rounded-lg border text-sm font-black transition-colors ${marital === v ? "border-brand-black bg-brand-black text-white" : "border-gray-300 bg-white text-gray-700 hover:border-brand-black"}`}>
                  {v}
                </button>
              ))}
            </div>
            {active > 0 && (
              <p className={`mt-2 flex gap-1.5 rounded-lg px-3 py-2 text-[13px] font-bold break-keep ${maritalChanged ? "bg-amber-50 text-amber-800" : "bg-gray-50 text-gray-600"}`} data-testid="admin-active-warning">
                <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" aria-hidden />
                진행 중인 신청 {active}건이 있습니다. 바꾸면 참가 자격과 맞지 않을 수 있어요.
              </p>
            )}
          </div>

          <label className="block">
            <span className="mb-1.5 flex items-center justify-between text-sm font-bold text-gray-700">
              <span>변경 사유 <span className="text-danger">*</span></span>
              <span className="text-xs font-medium text-gray-400 tabular-nums">{reason.length}/{REASON_MAX}</span>
            </span>
            <input type="text" value={reason} maxLength={REASON_MAX} onChange={e => setReason(e.target.value)} placeholder="예: 회원 전화 요청(번호 변경)" className={input} data-testid="admin-reason" />
          </label>

          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-bold text-gray-700">
            <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} className="h-5 w-5 flex-shrink-0 accent-brand-point" data-testid="admin-notify" />
            <span>
              변경 안내 문자 보내기
              <span className="block text-xs font-medium text-gray-500">휴대폰이 바뀔 때 새 번호로 1회</span>
            </span>
          </label>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-bold text-red-700" role="alert" data-testid="admin-edit-error">{error}</p>}

          <div>
            <h4 className="text-sm font-black text-gray-800">변경 기록</h4>
            {!detail && !detailError && <p className="mt-2 flex items-center gap-1.5 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> 불러오는 중</p>}
            {detailError && <p className="mt-2 text-sm text-red-600">{detailError}</p>}
            {detail && detail.changes.length === 0 && <p className="mt-2 text-sm text-gray-500">기록이 없습니다.</p>}
            {detail && detail.changes.length > 0 && (
              <ul className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200 text-[13px]" data-testid="admin-changes">
                {detail.changes.map((c, i) => (
                  <li key={i} className="px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 text-gray-500">
                      <span className="tabular-nums">{formatKST(c.at)}</span>
                      <span>{c.via === "admin" ? `관리자 ${c.by}` : "회원 본인(인증번호)"}</span>
                    </div>
                    <p className="mt-0.5 font-bold text-gray-800 tabular-nums">
                      {c.field === "phone" ? "휴대폰" : "혼인여부"}: {c.old || "-"} → {c.new || "-"}
                    </p>
                    {c.reason && <p className="mt-0.5 text-gray-600 break-keep">사유: {c.reason}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-gray-100 px-5 py-4">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-11 rounded-lg border border-gray-300 bg-white text-sm font-bold text-gray-700 hover:bg-gray-50">닫기</button>
          <button type="button" onClick={save} disabled={saving} className="min-h-11 rounded-lg bg-brand-black text-sm font-black text-white hover:bg-brand-point hover:text-black disabled:opacity-50" data-testid="admin-save">
            {saving ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>
    </div>
  );
}
