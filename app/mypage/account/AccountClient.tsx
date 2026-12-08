"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Heart, Info, KeyRound, Loader2, Pencil, Smartphone, UserRound } from "lucide-react";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import { useAuth } from "../../context/AuthContext";

// docs/specs/account-edit.md 2장 — 휴대폰 번호(인증번호 확인)·혼인여부만 바꿀 수 있다
const LOGIN_URL = "/login/?redirect=/mypage/account/";
const MARITAL_VALUES = ["싱글", "돌싱"] as const;
type Marital = (typeof MARITAL_VALUES)[number];
const ACTIVE_BOOKING_MSG = "진행 중인 파티 신청이 있어 지금은 바꿀 수 없어요. 신청한 파티가 끝난 뒤 바꾸시거나 고객센터로 문의해주세요.";

type Me = {
  name: string;
  gender: string;
  birthDate: string;
  email: string;
  phoneMasked: string;
  maritalStatus: "" | Marital;
  maritalLocked: boolean;
};

type ApiResult = { ok?: boolean; error?: string; code?: string; [k: string]: unknown };

async function post(url: string, body: object): Promise<{ status: number; data: ApiResult }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      cache: "no-store",
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as ApiResult;
    return { status: res.status, data };
  } catch {
    return { status: 0, data: { ok: false, error: "네트워크 오류가 발생했어요. 잠시 후 다시 시도해주세요." } };
  }
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

function Card({ icon, title, children, testId }: { icon: ReactNode; title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="rounded-2xl bg-white p-5 lg:p-7" data-testid={testId}>
      <h2 className="flex items-center gap-2 text-lg font-black tracking-tight lg:text-xl">{icon} {title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Notice({ tone, children, testId }: { tone: "ok" | "error" | "info"; children: ReactNode; testId?: string }) {
  const cls = tone === "ok" ? "bg-emerald-50 text-emerald-800" : tone === "error" ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-700";
  return (
    <p className={`mt-3 rounded-xl px-3.5 py-2.5 text-sm font-bold break-keep ${cls}`} role={tone === "error" ? "alert" : "status"} data-testid={testId}>
      {children}
    </p>
  );
}

export default function AccountClient() {
  const { mounted, isLoggedIn, userRole, logout, refreshProfile } = useAuth();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [loadError, setLoadError] = useState("");

  // 휴대폰 변경
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [sentPhone, setSentPhone] = useState("");     // 인증번호를 보낸 번호(숫자만)
  const [code, setCode] = useState("");
  const [testCode, setTestCode] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);

  // 혼인여부 변경
  const [maritalOpen, setMaritalOpen] = useState(false);
  const [maritalPick, setMaritalPick] = useState<"" | Marital>("");
  const [maritalConfirm, setMaritalConfirm] = useState(false);
  const [maritalBusy, setMaritalBusy] = useState(false);
  const [maritalMsg, setMaritalMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const sessionExpired = useCallback(() => {
    alert("로그인 세션이 만료되었습니다. 다시 로그인해 주세요.");
    logout();
    router.push(LOGIN_URL);
  }, [logout, router]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/account/me.php", { credentials: "include", cache: "no-store" });
      if (res.status === 401) { sessionExpired(); return; }
      const d = await res.json().catch(() => ({}));
      if (!d?.ok) { setLoadError(d?.error || "회원정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요."); return; }
      setLoadError("");
      setMe({
        name: String(d.name ?? ""), gender: String(d.gender ?? ""), birthDate: String(d.birthDate ?? ""),
        email: String(d.email ?? ""), phoneMasked: String(d.phoneMasked ?? ""),
        maritalStatus: d.maritalStatus === "싱글" || d.maritalStatus === "돌싱" ? d.maritalStatus : "",
        maritalLocked: !!d.maritalLocked,
      });
    } catch {
      setLoadError("회원정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
    }
  }, [sessionExpired]);

  useEffect(() => {
    if (!mounted) return;
    if (!isLoggedIn) { router.push(LOGIN_URL); return; }
    if (userRole === "admin") { router.push("/mypage/"); return; }
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [mounted, isLoggedIn, userRole, router, load]);

  // 카운트다운 — 인증번호를 보낸 뒤에만 1초마다
  useEffect(() => {
    if (!sentPhone) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentPhone]);

  const leftSec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const resendSec = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const newDigits = newPhone.replace(/\D/g, "");

  const resetPhone = () => {
    setPhoneOpen(false); setNewPhone(""); setSentPhone(""); setCode(""); setTestCode("");
    setExpiresAt(0); setResendAt(0);
  };

  const sendCode = async () => {
    if (phoneBusy) return;
    if (!/^01\d{8,9}$/.test(newDigits)) { setPhoneMsg({ tone: "error", text: "휴대폰 번호를 확인해주세요. (01로 시작하는 10~11자리)" }); return; }
    setPhoneBusy(true); setPhoneMsg(null);
    const { status, data } = await post("/api/account/phone-code.php", { phone: newDigits });
    setPhoneBusy(false);
    if (status === 401) { sessionExpired(); return; }
    if (!data.ok) { setPhoneMsg({ tone: "error", text: data.error || "문자를 보내지 못했어요. 잠시 후 다시 시도해주세요." }); return; }
    const t = Date.now();
    setNow(t);
    setSentPhone(newDigits);
    setCode("");
    setExpiresAt(t + Number(data.expiresIn ?? 180) * 1000);
    setResendAt(t + Number(data.resendIn ?? 60) * 1000);
    setTestCode(typeof data.testCode === "string" ? data.testCode : "");
    setPhoneMsg({ tone: "info", text: "인증번호를 보냈어요. 3분 안에 입력해주세요." });
  };

  const verifyCode = async () => {
    if (phoneBusy || !sentPhone) return;
    if (leftSec <= 0) { setPhoneMsg({ tone: "error", text: "인증 시간이 지났어요. 인증번호를 다시 받아주세요." }); return; }
    if (!/^\d{6}$/.test(code)) { setPhoneMsg({ tone: "error", text: "인증번호 6자리를 입력해주세요." }); return; }
    setPhoneBusy(true);
    const { status, data } = await post("/api/account/phone-verify.php", { phone: sentPhone, code });
    setPhoneBusy(false);
    if (status === 401) { sessionExpired(); return; }
    if (!data.ok) {
      // 인증번호가 폐기된 경우(시간 초과·5회 틀림·중복 번호)는 다시 받도록 입력 단계로 되돌린다
      if (data.code === "EXPIRED" || data.code === "TOO_MANY_TRIES" || data.code === "NO_CODE" || data.code === "PHONE_IN_USE" || data.code === "PHONE_MISMATCH") {
        setSentPhone(""); setCode(""); setTestCode(""); setExpiresAt(0);
      }
      setPhoneMsg({ tone: "error", text: data.error || "번호를 바꾸지 못했어요. 잠시 후 다시 시도해주세요." });
      return;
    }
    setMe(m => (m ? { ...m, phoneMasked: String(data.phoneMasked ?? m.phoneMasked) } : m));
    resetPhone();
    setPhoneMsg({ tone: "ok", text: "휴대폰 번호가 변경되었어요." });
    void refreshProfile();
  };

  const saveMarital = async () => {
    if (!maritalPick || maritalBusy) return;
    setMaritalConfirm(false);
    setMaritalBusy(true); setMaritalMsg(null);
    const { status, data } = await post("/api/account/marital.php", { maritalStatus: maritalPick });
    setMaritalBusy(false);
    if (status === 401) { sessionExpired(); return; }
    if (!data.ok) {
      if (data.code === "HAS_ACTIVE_BOOKING") setMe(m => (m ? { ...m, maritalLocked: true } : m));
      setMaritalMsg({ tone: "error", text: data.error || "혼인여부를 바꾸지 못했어요. 잠시 후 다시 시도해주세요." });
      return;
    }
    setMe(m => (m ? { ...m, maritalStatus: maritalPick } : m));
    setMaritalOpen(false);
    setMaritalMsg({ tone: "ok", text: "혼인여부가 변경되었어요." });
    void refreshProfile();
  };

  if (!mounted || !isLoggedIn || userRole === "admin" || (!me && !loadError)) {
    return (
      <div className="flex min-h-screen flex-col">
        <Header />
        <main className="flex flex-1 items-center justify-center" aria-busy="true">
          <Loader2 className="animate-spin text-brand-point-ink" size={36} aria-label="불러오는 중" />
        </main>
      </div>
    );
  }

  const btnPrimary = "inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-black px-4 text-sm font-black text-white transition-colors hover:bg-brand-point hover:text-black disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500";
  const btnGhost = "inline-flex min-h-11 items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-sm font-bold text-gray-700 transition-colors hover:border-brand-black hover:text-brand-black disabled:cursor-not-allowed disabled:opacity-50";
  const input = "min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-base outline-none focus:border-brand-point focus:ring-2 focus:ring-brand-point/30";

  return (
    <div className="flex min-h-screen flex-col bg-brand-lightgray">
      <Header />
      <main className="flex-1 pb-12 pt-5 lg:pb-16 lg:pt-10">
        <div className="mx-auto max-w-6xl px-4 lg:px-6">
          <Link href="/mypage/" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-gray-600 no-underline hover:text-brand-black">
            <ArrowLeft size={16} aria-hidden /> 마이페이지로
          </Link>
          <h1 className="mt-1 text-2xl font-black tracking-tight lg:text-3xl">회원정보 수정</h1>
          <p className="mt-1.5 text-sm text-gray-600 break-keep lg:text-base">휴대폰 번호와 혼인여부를 바꿀 수 있어요.</p>

          {loadError && <Notice tone="error">{loadError}</Notice>}

          {me && (
            <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:items-start lg:gap-8">
              {/* 1. 기본 정보 (보기만) */}
              <Card icon={<UserRound size={20} className="text-brand-point-ink" aria-hidden />} title="기본 정보" testId="account-basic">
                <dl className="divide-y divide-gray-100 text-sm">
                  {([["이름", me.name], ["성별", me.gender], ["생년월일", me.birthDate], ["이메일(아이디)", me.email]] as const).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-4 py-3">
                      <dt className="flex-shrink-0 font-bold text-gray-500">{k}</dt>
                      <dd className="min-w-0 break-all text-right font-bold text-gray-900">{v || "-"}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 flex gap-1.5 rounded-xl bg-gray-50 px-3.5 py-3 text-[13px] leading-relaxed text-gray-600 break-keep">
                  <Info size={15} className="mt-0.5 flex-shrink-0 text-gray-400" aria-hidden />
                  <span>이름·성별·생년월일은 본인인증 정보라 변경할 수 없어요. 개명 등으로 변경이 필요하면 고객센터(info@thewoollim.com)로 문의해주세요.</span>
                </p>
              </Card>

              <div className="grid gap-6 lg:gap-8">
                {/* 2. 휴대폰 번호 */}
                <Card icon={<Smartphone size={20} className="text-brand-point-ink" aria-hidden />} title="휴대폰 번호" testId="account-phone">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-lg font-black tabular-nums" data-testid="phone-masked">{me.phoneMasked || "-"}</p>
                    {!phoneOpen && (
                      <button type="button" className={btnGhost} onClick={() => { setPhoneOpen(true); setPhoneMsg(null); }} data-testid="phone-change">변경</button>
                    )}
                  </div>
                  {phoneOpen && (
                    <div className="mt-4 space-y-3">
                      <label className="block text-sm font-bold text-gray-700" htmlFor="new-phone">새 휴대폰 번호</label>
                      <div className="flex gap-2">
                        <input
                          id="new-phone" type="tel" inputMode="numeric" autoComplete="tel" maxLength={13}
                          placeholder="01012345678" value={newPhone}
                          onChange={e => setNewPhone(e.target.value.replace(/[^\d-]/g, ""))}
                          disabled={!!sentPhone || phoneBusy}
                          className={`${input} disabled:bg-gray-100`} data-testid="phone-input"
                        />
                        <button
                          type="button" className={`${btnPrimary} flex-shrink-0`} onClick={sendCode}
                          disabled={phoneBusy || (!!sentPhone && resendSec > 0)} data-testid="phone-send"
                        >
                          {!sentPhone ? "인증번호 받기" : resendSec > 0 ? `다시 받기 (${resendSec}초)` : "다시 받기"}
                        </button>
                      </div>
                      {sentPhone && (
                        <>
                          <div className="flex gap-2">
                            <div className="relative flex-1">
                              <input
                                type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="인증번호 6자리"
                                value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                className={`${input} pr-16 tracking-widest`} data-testid="code-input" aria-label="인증번호"
                              />
                              <span className={`absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-black tabular-nums ${leftSec > 0 ? "text-danger" : "text-gray-400"}`} data-testid="code-timer">
                                {mmss(leftSec)}
                              </span>
                            </div>
                            <button type="button" className={`${btnPrimary} flex-shrink-0`} onClick={verifyCode} disabled={phoneBusy || code.length !== 6} data-testid="code-verify">확인</button>
                          </div>
                          {testCode && (
                            <p className="text-xs font-bold text-gray-500" data-testid="test-code">테스트 회원 인증번호: {testCode}</p>
                          )}
                          <button type="button" className="text-sm font-bold text-gray-500 underline underline-offset-2 hover:text-brand-black"
                            onClick={() => { setSentPhone(""); setCode(""); setTestCode(""); setExpiresAt(0); setPhoneMsg(null); }}>
                            번호 다시 입력
                          </button>
                        </>
                      )}
                      <p className="text-[13px] leading-relaxed text-gray-500 break-keep">
                        바뀐 번호로 파티 안내 문자가 발송되고, 매칭에 성공하면 상대방에게 이 번호가 전달돼요.
                      </p>
                      <button type="button" className={btnGhost} onClick={() => { resetPhone(); setPhoneMsg(null); }} disabled={phoneBusy}>취소</button>
                    </div>
                  )}
                  {phoneMsg && <Notice tone={phoneMsg.tone} testId="phone-msg">{phoneMsg.tone === "ok" && <CheckCircle2 size={15} className="mr-1 inline -mt-0.5" aria-hidden />}{phoneMsg.text}</Notice>}
                </Card>

                {/* 3. 혼인여부 */}
                <Card icon={<Heart size={20} className="text-brand-point-ink" aria-hidden />} title="혼인여부" testId="account-marital">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-lg font-black" data-testid="marital-value">{me.maritalStatus || "미입력"}</p>
                    {!maritalOpen && (
                      <button
                        type="button" className={btnGhost} disabled={me.maritalLocked} data-testid="marital-change"
                        onClick={() => { setMaritalOpen(true); setMaritalPick(me.maritalStatus); setMaritalMsg(null); }}
                      >변경</button>
                    )}
                  </div>
                  {me.maritalLocked && <Notice tone="info" testId="marital-locked">{ACTIVE_BOOKING_MSG}</Notice>}
                  {maritalOpen && !me.maritalLocked && (
                    <div className="mt-4">
                      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="혼인여부">
                        {MARITAL_VALUES.map(v => (
                          <button
                            key={v} type="button" role="radio" aria-checked={maritalPick === v} onClick={() => setMaritalPick(v)}
                            className={`min-h-11 rounded-xl border text-sm font-black transition-colors ${maritalPick === v ? "border-brand-black bg-brand-black text-white" : "border-gray-300 bg-white text-gray-700 hover:border-brand-black"}`}
                            data-testid={`marital-pick-${v}`}
                          >{v}</button>
                        ))}
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button type="button" className={btnGhost} onClick={() => setMaritalOpen(false)} disabled={maritalBusy}>취소</button>
                        <button
                          type="button" className={`${btnPrimary} flex-1`} data-testid="marital-save"
                          disabled={maritalBusy || !maritalPick || maritalPick === me.maritalStatus}
                          onClick={() => setMaritalConfirm(true)}
                        >저장</button>
                      </div>
                    </div>
                  )}
                  {maritalMsg && <Notice tone={maritalMsg.tone} testId="marital-msg">{maritalMsg.text}</Notice>}
                </Card>
              </div>
            </div>
          )}

          {/* 4. 바로가기 */}
          <div className="mt-6 grid grid-cols-2 gap-2 lg:mt-8 lg:flex lg:gap-3">
            <Link href="/profile-setup/" className={`${btnGhost} gap-1.5 no-underline`}><Pencil size={16} aria-hidden /> 프로필 카드 수정</Link>
            <Link href="/mypage/#password" className={`${btnGhost} gap-1.5 no-underline`}><KeyRound size={16} aria-hidden /> 비밀번호 변경</Link>
          </div>
        </div>
      </main>
      <Footer />

      {maritalConfirm && maritalPick && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" role="dialog" aria-modal="true" aria-labelledby="marital-confirm-title">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <p id="marital-confirm-title" className="text-base font-black leading-relaxed break-keep" data-testid="marital-confirm-text">
              혼인여부를 {maritalPick}(으)로 바꿀까요? 신청할 수 있는 파티가 달라질 수 있어요.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" className={btnGhost} onClick={() => setMaritalConfirm(false)}>취소</button>
              <button type="button" className={btnPrimary} onClick={saveMarital} data-testid="marital-confirm-ok">바꾸기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
