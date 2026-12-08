"use client";

import { useEffect, useState, useCallback, useRef, useMemo, Fragment } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Users, Ticket, Tag, Building2, LogOut, ShieldCheck, CheckCircle2, Clock, AlertTriangle, Calendar, Plus, Pencil, Trash2, ImageIcon, X, FileText, Search, StickyNote, Save, ChevronDown, CreditCard, RotateCcw, Star, GalleryHorizontal, Menu, BadgeCheck, Link2 } from "lucide-react";
import { useParties, broadcastPartiesUpdated } from "../../lib/useParties";
import { formatPhoneKR } from "../../lib/phone";
import { calculateRefund, refundRateLabel } from "../../lib/refund";
import { formatKST } from "../../lib/datetime";
import { partyVisibility, partyTypeOf, basePriceForGender, discountedPrice, partyHasDiscount, PARTY_TYPES, PARTY_TYPE_ADMIN_LABELS, THEMES, LEGACY_THEMES, categoryLabel, type Party, type PartyType, type Theme } from "../../lib/data";
import { templateFor, normalizeDetail, withGuideDefaults, compactDetailForSave, defaultNotice, type PartyDetail } from "../../lib/partyDetailTemplates";
import PartyDetailEditor, { validateDetail, type DetailSourceParty } from "./PartyDetailEditor";
import PartyHeroCropModal from "./PartyHeroCropModal";
import TestUsersTools from "./TestUsersTools";
import HeroEditor from "./HeroEditor";
import VerificationReview from "./VerificationReview";
import PaylinkAdmin from "./PaylinkAdmin";
import VerificationPhotoButton from "./VerificationPhotoButton";
import PartyOptionsEditor from "./PartyOptionsEditor";
import MemberEditModal from "./MemberEditModal";
import { RecruitChip, RecruitButtons, RecruitBar, PartyCancelPanel } from "./PartyRecruitControls";
import DiscountArrow from "../../components/DiscountArrow";
import DiscountBadge from "../../components/DiscountBadge";
import {
  EMPTY_OPTIONS_DRAFT, draftFromParty, draftToPayload, validateOptionsDraft, duplicateOptionSessions, optionsMinPrice, normalizeSessions, normalizeOptions,
  type OptionsDraft, type OptionApplicants, type PartySession, type PartyOption,
} from "../../lib/partyOptions";

type AdminUser = {
  id: number; email: string; name: string; gender: string; phone: string;
  location: string; job: string; mbti: string; birth_date: string;
  marital_status?: string;  // '싱글' | '돌싱' | '' (미입력) — DB 컬럼명 그대로 (admin/users.php 응답)
  interests: string; idealType: string;
  sns_provider: string | null; status: string; created_at: string;
  role?: "user" | "admin";
};
type BookingRow = {
  id: string; partyId: string; status: string; createdAt: string; total?: number;
  paymentMethod?: string | null; // 'vbank' = 무통장 입금 (v7.0)
  couponCode?: string | null;    // 이 예약에 적용된 쿠폰 코드 (쿠폰을 안 썼으면 null/없음)
  userEmail: string; userName: string; userGender: string; userPhone: string;
  userMbti?: string; userJob?: string; userBirthDate?: string;
  userStatus?: string;       // 'active' | 'withdrawn' — 회원 탈퇴 여부
  userInterests?: string; userIdealType?: string;
  optionName?: string;       // 솔로파티 참가 구성 예약 — 결제 당시 항목 이름
  sessionIds?: string[];     // 포함 회차 (예약 사본)
  cancelRequestedAt?: string;   // 회원 취소요청 시각
  refundRequestRate?: number;   // 취소요청한 날 기준 환불 비율 (서버 저장, 승인 시 이 금액으로 환불)
  refundRequestAmount?: number; // 취소요청한 날 기준 환불 금액
  refundAmount?: number;        // 실제 환불액 (환불 완료 건)
};
type TabKey = "members" | "bookings" | "parties" | "coupons" | "company" | "hero" | "gallery" | "reviews" | "logs" | "cancel_requests" | "memos" | "verifications" | "paylinks";
/** 인증 심사 요약 — api/admin/verifications.php?summary=1 (회원 관리 표·확인할 업무) */
type VerifySummary = {
  pendingCount: number;
  users: Record<string, { photo: string; photoApproved: boolean; job: string; jobVerified: boolean; jobLabel: string | null }>;
};
const PHOTO_COL: Record<string, { label: string; tone: string }> = {
  pending: { label: "심사 중", tone: "bg-amber-100 text-amber-800" },
  approved: { label: "승인", tone: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "반려", tone: "bg-red-100 text-red-700" },
};
/** 모바일 메뉴 시트의 묶음 — 탭 key 만 나열 (라벨·아이콘은 TABS 그대로) */
const MOBILE_MENU_GROUPS: { label: string; keys: TabKey[] }[] = [
  { label: "운영",   keys: ["bookings", "parties", "cancel_requests", "paylinks", "verifications", "members", "coupons", "memos"] },
  { label: "콘텐츠", keys: ["hero", "gallery", "reviews"] },
  { label: "설정",   keys: ["company", "logs"] },
];

type MemoItem = {
  id: number;
  content: string;
  color: string;
  author_id: string;
  created_at: string;
  updated_at: string;
};

const MEMO_COLORS = [
  "#FEF9C3", // 연한 노랑
  "#CCFBF1", // 연한 청록
  "#FCE7F3", // 연한 핑크
  "#DBEAFE", // 연한 하늘
  "#DCFCE7", // 연한 연두
  "#FED7AA", // 연한 주황
  "#E9D5FF", // 연한 보라
  "#F3F4F6", // 연한 회색
];

type GalleryItem = {
  id: number;
  image_path: string;
  alt_text: string;
  sort_order: number;
  created_at?: string;
};

type AdminLogRow = {
  id: number;
  created_at: string;
  admin_id: string;
  ip: string;
  action: "login" | "logout" | "login_fail" | "create" | "update" | "delete" | "view" | string;
  target_type: string;
  target_id: string;
  summary: string;
  before_value: unknown;
  after_value: unknown;
  user_agent: string;
  /** 상세 정보 — 파티 삭제·예약 취소·환불 기록에만 있다 ({ "한글 항목": "값" }, api/admin/_log_detail.php) */
  detail?: Record<string, string> | null;
};

type PartyForm = {
  id?: string;
  partyType: "" | PartyType;   // 파티 종류 — 신규 등록은 기본값 없음 (고르지 않으면 저장 불가)
  title: string;
  description: string;
  dateString: string;
  calendarDate: string;
  location: string;
  target: string;
  price: number;        // 레거시 — priceMale/priceFemale 미설정 시 폴백
  priceMale: number;    // 남성 참가비 (KRW)
  priceFemale: number;  // 여성 참가비 (KRW)
  tag: string;
  maleStock: number;
  femaleStock: number;
  imageUrl: string;       // 대표이미지 — 파티신청(메인페이지)·파티 목록 카드
  heroImageUrl: string;   // 상단이미지 — 상세페이지 맨 위 16:9 (PartyHeroCropModal 로 잘라 올림)
  locationShort: string;  // 짧은 장소명 — 상세페이지 하단 바 (최대 10자, 비우면 지역 태그)
  // 참가 자격 제한 (선택). 빈 문자열은 무제한 의미.
  minAge: string;
  maxAge: string;
  allowedMaritalStatus: "all" | "싱글" | "돌싱";
  // 메인 페이지 카테고리 (선택). 빈 문자열은 미지정(대상별은 화면에 "누구나").
  targetGroup: "" | "싱글" | "돌싱";
  theme: "" | Theme;   // 예전 값(LEGACY_THEMES)은 이미 저장된 파티만 — 새로 고를 수 없다
  locationTag: "" | "서울" | "성남" | "수원" | "인천" | "용인" | "기타";
  // 솔로파티 참가 구성 (명세 docs/specs/party-options-solo.md 7-1) — "options" 면 남/여 참가비·정원 대신 회차·항목을 쓴다
  optionMode: "single" | "options";
  optionsDraft: OptionsDraft;
  couponDisabled: boolean; // 쿠폰 적용 불가 (매칭·솔로 공통) — 체크하면 이 파티 결제에 쿠폰을 쓸 수 없다
  discountRate: string;    // 할인율 (%) — 단일 가격 모드만. 빈 문자열 = 0 (할인 없음), 1~90 정수 (docs/specs/party-discount-rate.md 9장)
};
const EMPTY_PARTY: PartyForm = {
  partyType: "",
  title: "", description: "", dateString: "", calendarDate: "",
  location: "", target: "", price: 0, priceMale: 0, priceFemale: 0, tag: "주제별",
  maleStock: 12, femaleStock: 12, imageUrl: "", heroImageUrl: "", locationShort: "",
  minAge: "", maxAge: "", allowedMaritalStatus: "all",
  targetGroup: "", theme: "", locationTag: "",
  optionMode: "single", optionsDraft: EMPTY_OPTIONS_DRAFT,
  couponDisabled: false,
  discountRate: "",
};

/** 할인율 입력값 → 저장할 정수 (0~90 정수가 아니면 0 = 할인 없음, 서버 sanitizeParty 와 같은 규칙) */
function formDiscountRate(v: string): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 90 ? n : 0;
}

/** 비고 한 줄 — 과거에 함께 참가확정 완료됐던 파티의 날짜와, 그 파티에서 만났던(이번 파티 이성 신청자 중) 사람 이름 */
type BookingRemark = { date: string; names: string[] };

/** 이름 뒤 조사 "과/와" — 마지막 글자에 받침이 있으면 "과" (한글이 아니면 "와") */
function withJosa(name: string): string {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return name + (code >= 0 && code <= 11171 && code % 28 !== 0 ? "과" : "와");
}

/** 비고 한 칸 — 과거 파티마다 "OOO, OOO와 만난 적 있음" + 그 파티 날짜·시간 */
function RemarkList({ items }: { items: BookingRemark[] }) {
  return (
    <ul className="space-y-1.5" data-testid="booking-remarks">
      {items.map((r, i) => (
        <li key={i} className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 leading-snug break-keep">
          <span className="font-black text-amber-900">{r.names.slice(0, -1).map(n => `${n}, `).join("")}{withJosa(r.names[r.names.length - 1])}</span>
          <span className="text-amber-900"> 만난 적 있음</span>
          <span className="block mt-0.5 text-[11px] md:text-xs font-bold text-amber-800/80 tabular-nums">{r.date}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 비고 버튼 — "과거 파티 이력 있음 · N건". 누르면 버튼 바로 아래(공간이 없으면 위)에 작은 창으로 만났던 사람·날짜를 보여 준다.
 * 칸 폭·줄 높이가 늘어나지 않게 표 밖(body)에 그린다. 바깥 클릭·Esc·스크롤·창 크기 변경 시 닫힌다.
 */
function RemarksButton({ userName, items }: { userName: string; items: BookingRemark[] }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const open = pos !== null;
  const WIDTH = 300, GAP = 6, MARGIN = 8;
  const openPopover = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - WIDTH - MARGIN));
    const below = window.innerHeight - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    setPos(below >= 200 || below >= above
      ? { left, top: r.bottom + GAP, maxH: Math.max(120, below) }
      : { left, bottom: window.innerHeight - r.top + GAP, maxH: Math.max(120, above) });
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setPos(null);
    const inside = (t: EventTarget | null) => t instanceof Node && (!!popRef.current?.contains(t) || !!btnRef.current?.contains(t));
    const onDown = (e: MouseEvent | TouchEvent) => { if (!inside(e.target)) close(); };
    // Esc 는 이 작은 창만 닫는다 — 신청자 명단 패널도 Esc 로 닫히므로(window keydown) 여기서 전파를 멈춘다
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    const onScroll = (e: Event) => { if (!(e.target instanceof Node && popRef.current?.contains(e.target))) close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => (open ? setPos(null) : openPopover())}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-900 transition-colors hover:bg-amber-100 min-h-11 md:min-h-0"
        data-testid="booking-remarks-button"
      >
        <Clock size={12} aria-hidden />과거 파티 이력 있음
        <span className="font-bold text-amber-800/80">· {items.length}건</span>
        <ChevronDown size={12} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && pos && createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label={`${userName} 과거 파티 이력`}
          style={{ position: "fixed", left: pos.left, top: pos.top, bottom: pos.bottom, width: WIDTH, maxHeight: pos.maxH }}
          className="z-[300] overflow-y-auto rounded-xl border border-amber-200 bg-white p-3 text-xs md:text-sm text-gray-700 font-medium whitespace-normal shadow-xl"
          data-testid="booking-remarks-popover"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs md:text-sm font-black text-gray-800">{userName}님 과거 파티 이력</p>
            <button type="button" onClick={() => setPos(null)} aria-label="닫기" className="-m-1 p-1 text-gray-500 hover:text-brand-black">
              <X size={14} />
            </button>
          </div>
          <RemarkList items={items} />
        </div>,
        document.body,
      )}
    </>
  );
}

function BookingTable({ label, toneClass, rows, party, remarks, onApprove, onCancel, onConfirmVBank, onFullRefund, showOption = false }: {
  showOption?: boolean;   // 참가 구성이 있는 솔로파티 — 신청자 줄마다 항목 이름 열
  label: string;
  toneClass: string;
  rows: BookingRow[];
  party: { title: string; price: number } | undefined;
  remarks: Record<string, BookingRemark[]>;
  onApprove: (email: string, bookingId: string) => void;
  onCancel: (email: string, bookingId: string) => void;
  onConfirmVBank: (email: string, bookingId: string, defaultAmount: number) => void;
  onFullRefund: (email: string, bookingId: string) => void;
}) {
  // 카운트는 cancelled 제외 — 취소자는 아래 테이블 행에 line-through 로 보존만 됨.
  const activeCount = rows.filter(r => r.status !== "cancelled").length;
  return (
    <div className="border-t border-gray-100">
      <div className={`px-5 md:px-7 py-2.5 ${toneClass} text-xs md:text-sm font-black tracking-wider`}>
        {label} ({activeCount})
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs md:text-sm whitespace-nowrap">
          <thead className="bg-gray-50 text-gray-500 font-bold md:sticky md:top-0 md:z-10">
            <tr>
              {["이름", ...(showOption ? ["항목"] : []), "연락처", "생년월일", "직업", "결제금액", "상태", "관리", "쿠폰사용", "결제일", "이메일", "비고", "취소·환불"].map(h => (
                <th key={h} className={`text-left px-3 py-2.5 md:py-3 first:pl-5 md:first:pl-7 ${h === "결제금액" ? "md:text-right" : ""} ${h === "이름" ? "md:sticky md:left-0 md:z-20 md:bg-gray-50" : ""} ${h === "취소·환불" ? "md:border-l md:border-gray-200" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={showOption ? 13 : 12}className="text-center text-gray-500 py-6 text-xs">신청자 없음</td></tr>
            )}
            {rows.map(b => {
              const isCancelled = b.status === "cancelled";
              const meta = STATUS_LABEL[b.status] || STATUS_LABEL.paid_pending_profile;
              const confirmed = b.status === "confirmed";
              const birth = (b.userBirthDate ?? "").slice(0, 10) || "-";
              return (
                <tr key={b.id} className={`border-t border-gray-100 transition-colors ${isCancelled
                    ? "bg-gray-50 text-gray-500"
                    : "hover:bg-gray-50 md:even:bg-gray-50/50 md:hover:bg-brand-point/5"
                  }`}>
                  <td className={`px-3 py-2.5 md:py-3 first:pl-5 md:first:pl-7 font-bold md:sticky md:left-0 md:z-[1] ${isCancelled ? "line-through md:bg-gray-50" : "md:text-brand-black md:bg-white"}`}>
                    {b.userName}
                    {/* 현장 본인 확인용 승인 사진 (docs/specs/photo-job-verification.md 4-2) */}
                    {!isCancelled && b.userEmail && <VerificationPhotoButton email={b.userEmail} name={b.userName} />}
                  </td>
                  {showOption && <td className={`px-3 py-2.5 md:py-3 font-bold ${isCancelled ? "line-through" : ""}`}>{b.optionName || "-"}</td>}
                  <td className="px-3 py-2.5 md:py-3 tabular-nums">{formatPhoneKR(b.userPhone)}</td>
                  <td className="px-3 py-2.5 md:py-3 text-gray-600 tabular-nums" title="프로필 카드 기반 (수정 불가)">{birth}</td>
                  <td className="px-3 py-2.5 md:py-3">{b.userJob || "-"}</td>
                  <td className={`px-3 py-2.5 md:py-3 md:text-right md:tabular-nums font-black ${isCancelled ? "text-gray-500 line-through" : "text-brand-point-ink"}`}>₩{(b.total ?? party?.price ?? 0).toLocaleString()}</td>
                  <td className="px-3 py-2.5 md:py-3">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-black ${meta.tone}`}>{meta.label}</span>
                  </td>
                  <td className="px-3 py-2.5 md:py-3">
                    {isCancelled ? (
                      <span className="text-xs text-gray-500 font-bold">—</span>
                    ) : b.status === "completed" ? (
                      // 모임종료(투표 종료 후) 상태 — 변경 불가. 참가확정 버튼 숨김.
                      <span className="text-xs text-gray-500 font-bold">—</span>
                    ) : confirmed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 font-bold text-xs">
                        <CheckCircle2 size={13} /> 확정 완료
                      </span>
                    ) : (b.status === "cancel_requested" || b.status === "refund_completed") ? (
                      // 취소요청/환불완료 — [취소요청] 탭에서 처리. 여기선 참가확정 버튼 숨김(좌측 [취소]는 유지).
                      <span className="text-xs text-gray-500 font-bold">—</span>
                    ) : b.status === "vbank_pending" ? (
                      // 무통장 입금 신청자 — [결제확인] 시 pending_approval 전환 (파티 인원은 [참가확정] 때 +1)
                      <button type="button" onClick={() => onConfirmVBank(b.userEmail, b.id, b.total ?? party?.price ?? 0)}
                        className="inline-flex items-center gap-1 bg-[#fce5cd] text-danger px-2.5 md:px-3 py-1.5 rounded-lg text-xs font-black hover:brightness-95 transition-all min-h-11 md:min-h-0">
                        <CreditCard size={11} /> 결제확인
                      </button>
                    ) : (
                      <button onClick={() => onApprove(b.userEmail, b.id)}
                        className="inline-flex items-center gap-1 bg-brand-point text-brand-black px-2.5 md:px-3 py-1.5 rounded-lg text-xs font-black hover:brightness-95 transition-all min-h-11 md:min-h-0">
                        <CheckCircle2 size={11} /> 참가확정
                      </button>
                    )}
                  </td>
                  {/* 쿠폰사용 — 결제 때 이 예약에 적용된 쿠폰 코드. 쓰지 않았으면 빈칸 */}
                  <td className={`px-3 py-2.5 md:py-3 font-mono font-bold ${isCancelled ? "line-through" : "text-gray-800"}`}>{b.couponCode || ""}</td>
                  <td className="px-3 py-2.5 md:py-3 text-gray-500 md:tabular-nums">{b.createdAt?.slice(0, 10)}</td>
                  {/* v3.6: MBTI 컬럼만 이메일(로그인 아이디)로 교체. 길이 대응 — font-mono + text-xs (md:text-sm) + max-w + truncate.
                       탈퇴 회원은 시스템 익명화로 이메일이 매우 길어지므로 노출 생략 ("—"). */}
                  {b.userStatus === "withdrawn" ? (
                    <td className="px-3 py-2.5 md:py-3 text-xs md:text-sm text-gray-500">—</td>
                  ) : (
                    <td className="px-3 py-2.5 md:py-3 font-mono text-xs md:text-sm text-gray-700 max-w-[240px] md:max-w-[200px] truncate" title={b.userEmail || ""}>{b.userEmail || "-"}</td>
                  )}
                  {/* 비고 — 과거 파티 이력이 있으면 버튼만 (누르면 작은 창에 만났던 사람·날짜). 칸 폭·줄 높이는 한 줄 그대로 */}
                  <td className="px-3 py-2.5 md:py-3 text-xs md:text-sm text-gray-700 font-medium">
                    {isCancelled || !remarks[b.id]?.length ? "-" : <RemarksButton userName={b.userName} items={remarks[b.id]} />}
                  </td>
                  {/* 맨 오른쪽 [취소·환불] 컬럼 — 3가지 분기 (내용은 예전 맨 앞 [취소] 칸 그대로, 위치만 이동):
                       1) 회원탈퇴: userStatus === 'withdrawn' (booking 은 completed 상태로 보존됨)
                       2) 취소완료: booking status === 'cancelled'
                       3) 취소(버튼): 그 외 (정상 active 회원의 진행/완료 booking) */}
                  <td className="px-3 py-2.5 md:py-3 md:border-l md:border-gray-200">
                    {b.userStatus === "withdrawn" ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-black bg-gray-200 text-black">
                        회원탈퇴
                      </span>
                    ) : isCancelled ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-black bg-red-100 text-red-700">
                        <X size={11} /> 취소 완료
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {/* 100% 환불(신규) — 카드결제만 노출, 취소요청/환불완료 진행 중인 건은 [취소요청] 탭과 충돌 방지 위해 숨김.
                             무통장 건은 취소할 Toss 결제가 없어 버튼 대신 [무통장] 표기만. 기존 [취소] 버튼은 아래 그대로 유지. */}
                        {(b.status !== "cancel_requested" && b.status !== "refund_completed") && (
                          b.paymentMethod === "vbank" ? (
                            <span className="inline-flex items-center px-2 py-1.5 rounded-lg text-xs font-black bg-gray-100 text-gray-500 whitespace-nowrap">
                              무통장
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onFullRefund(b.userEmail, b.id)}
                              className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 px-2.5 py-1.5 rounded-lg text-xs font-black transition-colors whitespace-nowrap min-h-11 md:min-h-0"
                            >
                              <RotateCcw size={11} /> 100%환불
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => onCancel(b.userEmail, b.id)}
                          className="inline-flex items-center gap-1 bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-700 px-2.5 py-1.5 rounded-lg text-xs font-black transition-colors min-h-11 md:min-h-0"
                        >
                          <X size={11} /> 취소
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 파티 종류 배지 — 목록·예약 현황 공용 */
function PartyTypeBadge({ type }: { type: PartyType }) {
  return (
    <span className={`inline-block text-xs font-black px-2 py-0.5 rounded-full whitespace-nowrap ${type === "solo" ? "bg-gray-900 text-white" : "bg-brand-point/20 text-brand-black"}`}>
      {PARTY_TYPE_ADMIN_LABELS[type]}
    </span>
  );
}

function FormField({ label, value, onChange, placeholder, textarea, hint }: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; textarea?: boolean; hint?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-bold text-gray-700 mb-1.5">{label}</label>
      {textarea ? (
        <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={3}
          className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none resize-none" />
      ) : (
        <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
          className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0" />
      )}
      {hint && <p className="mt-1.5 text-[13px] md:text-sm font-bold text-gray-600">{hint}</p>}
    </div>
  );
}

const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  vbank_pending: { label: "입금 확인 중", tone: "bg-[#fce5cd] text-danger" },
  paid_pending_profile: { label: "결제완료(프로필 대기)", tone: "bg-amber-100 text-amber-800" },
  pending_approval: { label: "확정 대기 중", tone: "bg-[#F5F5DC] text-[#5D4037]" },
  confirmed: { label: "참가 확정 완료", tone: "bg-emerald-100 text-emerald-800" },
  // 모임종료 — 투표 종료 시 confirmed → completed 일괄 전환
  completed: { label: "모임종료", tone: "bg-gray-200 text-black font-bold" },
  cancel_requested: { label: "취소요청", tone: "bg-[#f4cccc] text-danger" },
  refund_completed: { label: "환불 완료", tone: "bg-gray-200 text-gray-600" },
  cancelled: { label: "취소됨", tone: "bg-gray-200 text-gray-600" },
};

/** 관리자 GET 응답의 파티별 값 — 종류·상세페이지 안내·참가 구성(회차·항목·신청자 수) */
type AdminPartyRow = {
  partyType: PartyType;
  detail: PartyDetail | null;
  sessions: PartySession[];
  options: PartyOption[];
  applicants: OptionApplicants | null;
  couponDisabled: boolean;
  discountRate: number;   // 할인율 0~90 (0 = 할인 없음)
};

/** 관리자 GET 응답 → 파티별 AdminPartyRow */
function buildAdminPartyRows(items: unknown[]): Record<string, AdminPartyRow> {
  const out: Record<string, AdminPartyRow> = {};
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const r = it as { id?: unknown; partyType?: string; detail?: unknown; sessions?: unknown; options?: unknown; applicants?: unknown; couponDisabled?: unknown; discountRate?: unknown };
    if (r.id == null) continue;
    const type = partyTypeOf(r);
    const options = type === "solo" ? normalizeOptions(r.options) : [];
    const sessions = options.length ? normalizeSessions(r.sessions) : [];
    const ap = (r.applicants && typeof r.applicants === "object") ? r.applicants as { options?: Record<string, number>; sessions?: Record<string, { male: number; female: number }>; seats?: Record<string, { male: number; female: number }> } : null;
    out[String(r.id)] = {
      partyType: type, detail: normalizeDetail(r.detail), sessions, options,
      applicants: ap ? { options: ap.options ?? {}, sessions: ap.sessions ?? {}, seats: ap.seats ?? {} } : null,
      couponDisabled: r.couponDisabled === true,
      discountRate: typeof r.discountRate === "number" ? formDiscountRate(String(r.discountRate)) : 0,
    };
  }
  return out;
}

/** 회차별 인원/정원 한 줄 — "1부 남 9/20 · 여 8/20 | 2부 남 7/15 · 여 6/15" (취소되지 않은 신청 기준, 위 남/여 숫자와 같은 규칙) */
function sessionCountsLine(sessions: PartySession[], rows: BookingRow[]): string {
  return sessions.map(s => {
    const active = rows.filter(r => r.status !== "cancelled" && (r.sessionIds ?? []).includes(s.id));
    const m = active.filter(r => r.userGender === "남성").length;
    const f = active.filter(r => r.userGender === "여성").length;
    return `${s.name} 남 ${m}/${s.maleStock} · 여 ${f}/${s.femaleStock}`;
  }).join(" | ");
}

export default function AdminDashboard() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [tab, setTab] = useState<TabKey>("members");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false); // UI 전용 — 모바일 메뉴 시트 열림
  // 운영 현황 팝업 (v7.0) — 진입 시 1회 노출, '오늘 하루 열지 않기' 시 당일 숨김
  const [showOpsPopup, setShowOpsPopup] = useState(false);
  const [verifySummary, setVerifySummary] = useState<VerifySummary>({ pendingCount: 0, users: {} });
  const [opsHideToday, setOpsHideToday] = useState(false);
  const [opsNow, setOpsNow] = useState("");
  const [opsErrorCount, setOpsErrorCount] = useState(0);
  const [opsErrorAcking, setOpsErrorAcking] = useState(false);
  const [opsSmsRemainLms, setOpsSmsRemainLms] = useState<number | null>(null);
  const PARTIES = useParties();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [editUser, setEditUser] = useState<AdminUser | null>(null);   // [정보 수정] 창 대상
  const [bookings, setBookings] = useState<BookingRow[]>([]);

  // 비고: 같은 파티에 신청한 이성 신청자와 과거 파티(신청 결제일 이전)에서 함께 참가확정 완료됐던 파티 날짜·시간과
  // 그때 만났던 사람(이번 파티 이성 신청자) 이름. 판단 기준은 예전과 같고, 이름만 함께 담는다 (2026-10-22)
  // 상태 필터와 무관하게 전체 예약으로 계산한다 (필터로 상대 신청자가 빠져도 기록이 누락되지 않도록)
  const remarksByBookingId = useMemo(() => {
    const DONE = new Set(["confirmed", "completed"]);
    const partyStartMs = (p: Party): number | null => {
      const m = /(\d{1,2}):(\d{2})/.exec(p.dateString || "");
      if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(p.calendarDate || "")) return null;
      const ms = new Date(`${p.calendarDate}T${m[1].padStart(2, "0")}:${m[2]}:00+09:00`).getTime();
      return Number.isNaN(ms) ? null : ms;
    };
    const doneKeys = new Set<string>();
    const activeByParty = new Map<string, BookingRow[]>();
    for (const b of bookings) {
      if (b.status === "cancelled") continue;
      const list = activeByParty.get(b.partyId) ?? [];
      list.push(b);
      activeByParty.set(b.partyId, list);
      if (DONE.has(b.status)) doneKeys.add(`${b.partyId}|${b.userEmail}`);
    }
    const pastParties = PARTIES
      .map(p => ({ party: p, startMs: partyStartMs(p) }))
      .filter((x): x is { party: Party; startMs: number } => x.startMs !== null)
      .sort((a, b) => a.startMs - b.startMs);
    const isMF = (g: string) => g === "남성" || g === "여성";
    const result: Record<string, BookingRemark[]> = {};
    for (const b of bookings) {
      if (b.status === "cancelled" || !isMF(b.userGender)) continue;
      const createdMs = new Date(b.createdAt).getTime();
      if (Number.isNaN(createdMs)) continue;
      const counterparts = (activeByParty.get(b.partyId) ?? [])
        .filter(o => isMF(o.userGender) && o.userGender !== b.userGender && o.userEmail !== b.userEmail);
      if (counterparts.length === 0) continue;
      const lines: BookingRemark[] = [];
      for (const { party, startMs } of pastParties) {
        if (startMs >= createdMs) break;
        if (!doneKeys.has(`${party.id}|${b.userEmail}`)) continue;
        const met = counterparts.filter(o => doneKeys.has(`${party.id}|${o.userEmail}`));
        if (met.length > 0) lines.push({ date: party.dateString, names: [...new Set(met.map(o => o.userName || o.userEmail))] });
      }
      if (lines.length > 0) result[b.id] = lines;
    }
    return result;
  }, [bookings, PARTIES]);
  type Coupon = {
    code: string;
    discount_type: "amount" | "percent";    // 정액(KRW) / 정률(%)
    amount: number;                          // type=amount → KRW, type=percent → 1~100
    max_discount: number;                    // type=percent 의 차감 한도 (KRW), 0 = 무제한 (UI 노출은 제거, 데이터/계산은 유지)
    max_count: number;                       // 총 발급 가능 수량, 0 = 무제한
    maleAllowed: boolean;                    // 할인 대상 — 남성 사용 가능 여부 (기본 true)
    femaleAllowed: boolean;                  // 할인 대상 — 여성 사용 가능 여부 (기본 true)
    expiresAt: string;
    active: boolean;
    createdAt?: string;
    used_count?: number;                     // 서버에서 GET 시점 집계 (read-only)
  };
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  // 쿠폰 추가/수정 중 미저장 변경 플래그 — 30초 주기 자동 새로고침(loadAll)이
  // 저장 전 로컬 draft(새로 추가한 쿠폰 등)를 서버 목록으로 덮어써 사라지는 문제 방지.
  const couponsDirtyRef = useRef(false);
  const [company, setCompany] = useState({ name: "", ceo: "", biz_no: "", address: "", telecom: "" });
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [galleryUploading, setGalleryUploading] = useState(false);
  // 후기게시판 관리
  type AdminReview = {
    id: number;
    user_id: number | null;
    author_name: string | null;
    author_email: string | null;
    author_phone: string | null;
    gender: string;
    age_group: string;
    rating: number;
    content: string;
    is_admin_created: number;
    created_at: string;
    updated_at: string;
  };
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [reviewEditId, setReviewEditId] = useState<number | null>(null);
  const [reviewForm, setReviewForm] = useState({ gender: "여성", age_group: "", rating: 5, content: "" });
  // 업무 메모 (포스트잇)
  const [memos, setMemos] = useState<MemoItem[]>([]);
  const [memoEditingId, setMemoEditingId] = useState<number | null>(null);
  const [memoDraft, setMemoDraft] = useState("");
  const [memoNewOpen, setMemoNewOpen] = useState(false);
  const [memoNewContent, setMemoNewContent] = useState("");
  const [memoNewColor, setMemoNewColor] = useState(MEMO_COLORS[0]);
  // 호스트 이름 매핑 (관리자 전용 — partyId → host_name)
  const [hostMap, setHostMap] = useState<Record<string, string>>({});
  const [hostEditingId, setHostEditingId] = useState<string | null>(null);
  const [hostDraft, setHostDraft] = useState("");
  // 매칭 투표 제어/결과 UI 는 전용 투표관리페이지(/matching/results/admin8888)로 이관됨.
  // 본 대시보드는 host_name(담당자) 노출과 booking 상태 배지(모임종료 등) 동기화만 담당.

  // 로그 관리 상태
  const [logs, setLogs] = useState<AdminLogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logFromDate, setLogFromDate] = useState("");
  const [logToDate, setLogToDate] = useState("");
  const [logAdminFilter, setLogAdminFilter] = useState("");
  const [logActionFilter, setLogActionFilter] = useState("");
  const [logExpanded, setLogExpanded] = useState<Set<number>>(new Set());

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const qs = new URLSearchParams();
      if (logFromDate) qs.set("from", logFromDate);
      if (logToDate) qs.set("to", logToDate);
      if (logAdminFilter.trim()) qs.set("admin", logAdminFilter.trim());
      if (logActionFilter) qs.set("action", logActionFilter);
      qs.set("limit", "300");
      const res = await fetch(`/api/admin/logs.php?${qs.toString()}`, { cache: "no-store", credentials: "include" });
      const d = await res.json();
      if (d?.ok) {
        setLogs(Array.isArray(d.rows) ? d.rows : []);
        setLogsTotal(Number(d.total) || 0);
      }
    } finally {
      setLogsLoading(false);
    }
  }, [logFromDate, logToDate, logAdminFilter, logActionFilter]);

  // 로그 탭 진입 시, 그리고 필터 변경 시 자동 로드
  useEffect(() => {
    if (tab === "logs" && authChecked) loadLogs();
  }, [tab, authChecked, loadLogs]);
  const [genderFilter, setGenderFilter] = useState<"all" | "남성" | "여성">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid_pending_profile" | "pending_approval" | "confirmed" | "completed">("all");
  const [cancelSearch, setCancelSearch] = useState(""); // [취소요청] 탭 검색어 (v7.0)
  const [vbankModal, setVbankModal] = useState<{ email: string; bookingId: string; amount: string } | null>(null);
  const [vbankError, setVbankError] = useState("");
  const [vbankSubmitting, setVbankSubmitting] = useState(false);
  // 월 필터 — 기본값: 현재 KST 월 (Asia/Seoul). 'all' = 모든 월 노출
  const [monthFilter, setMonthFilter] = useState<string>(() => {
    const kst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
    return `${kst.getFullYear()}-${String(kst.getMonth() + 1).padStart(2, "0")}`;
  });
  // 매칭파티 관리 탭 — 월 필터 (bookings 탭과 동일 패턴, 독립 상태 유지)
  const [partyMonthFilter, setPartyMonthFilter] = useState<string>(() => {
    const kst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
    return `${kst.getFullYear()}-${String(kst.getMonth() + 1).padStart(2, "0")}`;
  });
  // 신청자 명단 인라인 확장 패널 — 파티 카드 헤더 클릭 시 해당 카드 하단으로 슬라이드 다운.
  // null = 모두 접힘, partyId 문자열 = 해당 파티의 신청자 명단 펼침 (한 번에 하나만 열림)
  const [drawerPartyId, setDrawerPartyId] = useState<string | null>(null);
  // ESC 키로 닫기 (인라인 확장이라 body 스크롤 잠금은 불필요)
  useEffect(() => {
    if (!drawerPartyId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawerPartyId(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerPartyId]);
  // 탭 전환 시 자동 닫힘 — bookings 탭에서만 의미 있는 UI
  useEffect(() => {
    if (tab !== "bookings" && drawerPartyId) setDrawerPartyId(null);
  }, [tab, drawerPartyId]);
  const [memberMaritalFilter, setMemberMaritalFilter] = useState<"all" | "싱글" | "돌싱" | "empty">("all");
  const [memberSearch, setMemberSearch] = useState("");   // 이름/연락처/이메일 통합 검색

  // 파티 CRUD state
  const [partyForm, setPartyForm] = useState<PartyForm>(EMPTY_PARTY);
  const [partyEditMode, setPartyEditMode] = useState<"create" | "edit" | null>(null);
  // 이미지 업로드 중인 칸 — 대표이미지(imageUrl) / 상단이미지(heroImageUrl)
  const [uploading, setUploading] = useState<null | "imageUrl" | "heroImageUrl">(null);
  // 상단이미지 16:9 자르기 — 자르는 중인 파일, 마지막으로 고른 원본([수정]에서 다시 자르기)
  const [heroCropFile, setHeroCropFile] = useState<File | null>(null);
  const [heroSourceFile, setHeroSourceFile] = useState<File | null>(null);
  const heroFileInputRef = useRef<HTMLInputElement>(null);
  // 상세페이지 안내 편집 — 관리자 전용 GET(/api/admin/parties.php)의 저장값(detail)을 쓴다. 공개 목록 API 에는 detail 이 없다.
  const [adminPartyRows, setAdminPartyRows] = useState<Record<string, AdminPartyRow>>({});
  const [partyDetail, setPartyDetail] = useState<PartyDetail | null>(null);
  const [detailUsingDefault, setDetailUsingDefault] = useState(false);   // 수정 모드 — 저장된 detail 없는 파티
  const [detailTouched, setDetailTouched] = useState(false);             // 템플릿을 채운 뒤 내용을 고쳤는지
  const [partyModalTab, setPartyModalTab] = useState<"basic" | "detail">("basic");
  const [typeSwitchPrompt, setTypeSwitchPrompt] = useState<PartyType | null>(null);
  const [partyTypeFilter, setPartyTypeFilter] = useState<"all" | PartyType>("all");

  const resetPartyModal = () => {
    setPartyDetail(null); setDetailUsingDefault(false); setDetailTouched(false);
    setPartyModalTab("basic"); setTypeSwitchPrompt(null);
    setHeroCropFile(null); setHeroSourceFile(null);
  };
  const updatePartyDetail = (next: PartyDetail | ((prev: PartyDetail) => PartyDetail)) => {
    setPartyDetail(prev => (typeof next === "function" ? (prev ? next(prev) : prev) : next));
    setDetailTouched(true);
    setPartyFormDirty(true);
  };
  // 파티별 신청자 수 (취소·환불완료 제외) — 수정 모드에서 종류를 바꿀 때 확인창에 쓴다
  const activeApplicantCount = (partyId: string) =>
    bookings.filter(b => b.partyId === partyId && b.status !== "cancelled" && b.status !== "refund_completed").length;

  const selectPartyType = (t: PartyType) => {
    const prevType = partyForm.partyType;
    if (prevType === t) return;
    if (t === "matching" && partyHasOptionApplicants()) {
      alert("신청자가 있는 참가 구성은 지울 수 없어 로테이션소개팅으로 바꿀 수 없습니다.");
      return;
    }
    if (partyEditMode === "edit" && partyForm.id && prevType) {
      const n = activeApplicantCount(partyForm.id);
      if (n > 0 && !confirm(`신청자 ${n}명이 있는 파티의 종류를 변경합니다. 안내 문자와 투표 관리 방식이 바뀝니다. 계속하시겠습니까?`)) return;
    }
    // 매칭파티는 단일 가격만. 신규 솔로파티는 참가 구성 사용을 기본으로 (기존 파티는 저장된 방식 유지)
    setPartyForm(p => ({ ...p, partyType: t, ...(t === "matching" ? { optionMode: "single" as const } : partyEditMode === "create" ? { optionMode: "options" as const } : {}) }));
    // 기본 문구(필수 확인 사항의 회차 항목)용 — 바뀐 종류 기준 참가 구성 사용 여부
    const hs = t === "solo" && (partyEditMode === "create" || partyForm.optionMode === "options");
    setPartyFormDirty(true);
    if (!partyDetail) {
      // 신규 등록에서 종류를 처음 고르면 그 종류의 기본 내용으로 채운다
      setPartyDetail(templateFor(t, hs)); setDetailTouched(false);
    } else if (detailTouched || (partyEditMode === "edit" && !detailUsingDefault)) {
      // 고친 내용(또는 이 파티 전용으로 저장된 내용)이 있으면 바꿀지 묻는다
      setTypeSwitchPrompt(t);
    } else {
      setPartyDetail(templateFor(t, hs)); setDetailTouched(false);
    }
  };

  // 수정 중인 파티의 저장된 참가 구성에 신청자가 있는지 (있으면 구성 삭제·단일 가격·매칭파티 전환 불가)
  const partyHasOptionApplicants = () => {
    const ap = partyForm.id ? adminPartyRows[partyForm.id]?.applicants : null;
    return !!ap && Object.values(ap.options).some(n => n > 0);
  };
  const selectOptionMode = (m: "single" | "options") => {
    if (partyForm.optionMode === m) return;
    if (m === "single" && partyHasOptionApplicants()) {
      alert("신청자가 있는 참가 구성은 지울 수 없습니다.");
      return;
    }
    setPartyForm(p => ({ ...p, optionMode: m }));
    setPartyFormDirty(true);
    // 필수 확인 사항이 기본 문구 그대로면 회차 항목("신청한 회차 시간 지키기")을 참가 구성 사용 여부에 맞춘다
    const t = partyForm.partyType || "matching";
    setPartyDetail(prev => prev && JSON.stringify(prev.notice) === JSON.stringify(defaultNotice(t, m !== "options"))
      ? { ...prev, notice: defaultNotice(t, m === "options") } : prev);
  };

  // 수정 중인 파티의 공개 데이터 (모집 상태·취소 정보) — 모집 마감·파티 취소 컨트롤용
  const editingParty = partyEditMode === "edit" && partyForm.id ? PARTIES.find(p => p.id === partyForm.id) ?? null : null;
  const openPartyCreate = () => { setPartyForm(EMPTY_PARTY); resetPartyModal(); setPartyEditMode("create"); setPartyFormDirty(false); };
  const openPartyEdit = async (id: string) => {
    const p = PARTIES.find(x => x.id === id);
    if (!p) return;
    // 수정 창을 열 때 저장된 상세페이지 안내를 새로 읽는다 (실패하면 마지막으로 불러온 값 사용)
    let row = adminPartyRows[id];
    try {
      const r = await fetch("/api/admin/parties.php", { cache: "no-store", credentials: "include" }).then(x => x.json());
      if (Array.isArray(r?.items)) {
        const rows = buildAdminPartyRows(r.items);
        setAdminPartyRows(rows);
        row = rows[id] ?? row;
      }
    } catch { /* 마지막 값 사용 */ }
    const type = row?.partyType ?? partyTypeOf(p);
    const ams = p.allowedMaritalStatus;
    const tg = p.targetGroup;
    const th = p.theme;
    const lt = p.locationTag;
    setPartyForm({
      id: p.id, title: p.title, description: p.description ?? "",
      dateString: p.dateString, calendarDate: p.calendarDate,
      location: p.location, target: p.target, price: p.price,
      priceMale:   Number(p.priceMale   ?? 0),
      priceFemale: Number(p.priceFemale ?? 0),
      tag: p.tag,
      maleStock: p.maleStock, femaleStock: p.femaleStock,
      imageUrl: p.imageUrl ?? "",
      heroImageUrl: p.heroImageUrl ?? "",
      locationShort: p.locationShort ?? "",
      minAge: p.minAge != null ? String(p.minAge) : "",
      maxAge: p.maxAge != null ? String(p.maxAge) : "",
      allowedMaritalStatus: (ams === "싱글" || ams === "돌싱") ? ams : "all",
      targetGroup: (tg === "싱글" || tg === "돌싱") ? tg : "",
      theme: th && ([...THEMES, ...LEGACY_THEMES] as readonly string[]).includes(th) ? th : "",
      locationTag: (lt === "서울" || lt === "성남" || lt === "수원" || lt === "인천" || lt === "용인" || lt === "기타") ? lt : "",
      partyType: type,
      optionMode: row?.options?.length ? "options" : "single",
      optionsDraft: row?.options?.length ? draftFromParty(row.sessions, row.options) : EMPTY_OPTIONS_DRAFT,
      couponDisabled: row?.couponDisabled ?? !!p.couponDisabled,
      discountRate: (row?.discountRate ?? p.discountRate ?? 0) > 0 ? String(row?.discountRate ?? p.discountRate) : "",
    });
    resetPartyModal();
    // 저장된 안내에 참가 신청 방법·필수 확인 사항이 없으면 기본 문구로 채워 보여준다 (저장 때 기본 문구와 같으면 다시 빠진다)
    const hs = type === "solo" && !!row?.options?.length;
    setPartyDetail(row?.detail ? withGuideDefaults(row.detail, type, hs) : templateFor(type, hs));
    setDetailUsingDefault(!row?.detail);
    setPartyEditMode("edit");
    setPartyFormDirty(false);
  };
  const closePartyForm = () => {
    if (partyFormDirty) {
      if (!confirm("작성 중인 내용이 저장되지 않습니다.\n정말 닫으시겠습니까?")) return;
    }
    setPartyEditMode(null);
    setPartyForm(EMPTY_PARTY);
    resetPartyModal();
    setPartyFormDirty(false);
  };

  // 폼이 "더러워졌는지"(unsaved input) — beforeunload 가드용
  const [partyFormDirty, setPartyFormDirty] = useState(false);
  // 명시적 redirect 직전 beforeunload 가드 우회 (저장 후 dashboard 이동 시 중복 alert 방지)
  const skipBeforeUnloadRef = useRef(false);

  // 작성 중 이탈 방지 — 모달 열려있고 dirty면 새로고침/뒤로가기/탭 닫기 시 경고
  // 단, savePartyForm/deleteParty가 명시적으로 redirect할 때는 skipBeforeUnloadRef로 우회
  useEffect(() => {
    if (!partyEditMode || !partyFormDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      if (skipBeforeUnloadRef.current) return; // 저장 직후 의도된 navigation은 통과
      e.preventDefault();
      e.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [partyEditMode, partyFormDirty]);

  const savePartyForm = async () => {
    const f = partyForm;
    // 7가지 필수 항목 검증 — 누락 항목명을 alert 에 명시
    const missing: string[] = [];
    if (!f.partyType)                                     missing.push("파티 종류");
    if (!String(f.title).trim())                          missing.push("제목");
    if (!String(f.description ?? "").trim())              missing.push("내용/소개");
    if (!String(f.dateString).trim() || !String(f.calendarDate).trim()) missing.push("행사 일시");
    if (!String(f.location).trim())                       missing.push("장소");
    if (!String(f.target).trim())                         missing.push("대상");
    const useOptions = f.partyType === "solo" && f.optionMode === "options";
    if (useOptions) {
      // [참가 구성 사용] — 남/여 참가비·모집 인원 대신 회차·항목을 검사 (명세 7-1)
      const ap = f.id ? adminPartyRows[f.id]?.applicants : null;
      for (const e of validateOptionsDraft(f.optionsDraft, ap)) missing.push(`참가 구성: ${e}`);
    } else {
      if (!Number.isFinite(f.priceMale)   || f.priceMale   <= 0) missing.push("남성 참가비");
      if (!Number.isFinite(f.priceFemale) || f.priceFemale <= 0) missing.push("여성 참가비");
      if (!Number.isFinite(f.maleStock)   || f.maleStock   <= 0) missing.push("모집 인원(남성)");
      if (!Number.isFinite(f.femaleStock) || f.femaleStock <= 0) missing.push("모집 인원(여성)");
    }

    if (missing.length > 0) {
      setPartyModalTab("basic");
      alert(`모든 항목을 입력해야 등록이 가능합니다.\n[${missing.join(", ")}]을 확인해주세요.`);
      return;
    }
    const detailType = f.partyType || "matching";
    const detailFull = partyDetail ?? templateFor(detailType, useOptions);
    const detailErrors = validateDetail(detailFull);
    if (detailErrors.length > 0) {
      setPartyModalTab("detail");
      alert(`상세페이지 안내에서 다음 항목을 입력해주세요.\n[${detailErrors.join(", ")}]`);
      return;
    }
    // 기본 문구 그대로인 참가 신청 방법·필수 확인 사항과 번호 형식(기본)은 저장하지 않는다 — 편집하지 않은 파티는 그대로 보이도록
    const detail = compactDetailForSave(detailFull, detailType);
    // 참가 항목 설정 실수 경고 — 포함 회차가 같은 항목 (서버는 막지 않음, docs/specs/party-guide-edit.md 5장)
    if (useOptions) {
      const dups = duplicateOptionSessions(f.optionsDraft);
      if (dups.length > 0 && !confirm(dups.map(d => `「${d.a}」과 「${d.b}」의 포함 회차가 같습니다(${d.sessions}).`).join("\n") + " 그대로 저장할까요?")) return;
    }
    const action = partyEditMode === "create" ? "create" : "update";
    try {
      const res = await fetch("/api/admin/parties.php", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, party: partySavePayload(f, detail, useOptions) }),
      });
      const d = await res.json();
      if (!d?.ok) {
        alert("수정 중 오류가 발생했습니다." + (d?.error ? `\n(${d.error})` : ""));
        return; // 모달 유지 — 사용자가 입력값 보존
      }

      // 같은 브라우저 모든 탭(메인/상세 + 본 admin) 에 broadcast → useParties 가 즉시 refetch
      broadcastPartiesUpdated();
      // beforeunload 가드 우회 + dirty 해제 (중복 confirm 차단)
      skipBeforeUnloadRef.current = true;
      setPartyFormDirty(false);

      const wasCreate = action === "create";
      // 페이지 이동 없이 모달만 닫고 매칭파티 탭 유지 → 리스트는 broadcastPartiesUpdated 로 자동 최신화
      alert(wasCreate ? "등록되었습니다." : "수정되었습니다.");
      setPartyEditMode(null);
      setPartyForm(EMPTY_PARTY);
      resetPartyModal();
      setTab("parties");
      loadAll();
    } catch {
      alert("수정 중 오류가 발생했습니다.");
    }
  };

  /** 저장 요청 — 참가 구성 사용이면 sessions·options 를 보내고, 구성을 끄면(단일 가격) 빈 목록으로 지운다 */
  // 파티 목록 참가비 칸 — 할인율 (관리자 GET 값 우선, 참가 구성 파티는 0)과 "남 ₩55,000 / 여 ₩39,000" 문구 (rate 0 = 정가)
  const listDiscountRate = (p: Party): number => {
    const rate = adminPartyRows[p.id]?.discountRate ?? p.discountRate ?? 0;
    return !adminPartyRows[p.id]?.options?.length && partyHasDiscount({ ...p, discountRate: rate }) ? rate : 0;
  };
  const listPriceText = (p: Party, rate: number): string => {
    const amt = (g: "남성" | "여성") => `₩${discountedPrice(basePriceForGender(p, g), rate).toLocaleString()}`;
    return p.priceMale || p.priceFemale ? `남 ${amt("남성")} / 여 ${amt("여성")}` : `₩${discountedPrice(p.price, rate).toLocaleString()}`;
  };

  const partySavePayload = (f: PartyForm, detail: PartyDetail, useOptions: boolean) => {
    const { optionMode: _mode, optionsDraft, discountRate: rateInput, ...rest } = f;
    void _mode;
    // 할인율은 단일 가격 모드만 — 참가 구성 모드로 저장하면 0 (숨겨진 할인율이 남지 않게)
    const discountRate = useOptions ? 0 : formDiscountRate(rateInput);
    const hadOptions = !!(f.id && adminPartyRows[f.id]?.options?.length);
    if (useOptions) return { ...rest, discountRate, detail, ...draftToPayload(optionsDraft) };
    if (f.partyType === "solo" && hadOptions) return { ...rest, discountRate, detail, sessions: [], options: [] };
    return { ...rest, discountRate, detail };
  };

  const deleteParty = async (id: string) => {
    if (!confirm("이 파티를 삭제하시겠습니까?\n(예약된 회원이 있으면 데이터가 어긋날 수 있습니다.)")) return;
    try {
      const res = await fetch("/api/admin/parties.php", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id }),
      });
      const d = await res.json();
      if (!d?.ok) { alert("수정 중 오류가 발생했습니다." + (d?.error ? `\n(${d.error})` : "")); return; }
      broadcastPartiesUpdated();
      skipBeforeUnloadRef.current = true;
      setPartyFormDirty(false);
      alert("삭제되었습니다.");
      setPartyEditMode(null);
      setPartyForm(EMPTY_PARTY);
      setTab("parties");
    } catch {
      alert("수정 중 오류가 발생했습니다.");
    }
  };

  /** 파티 이미지 업로드 — 대표이미지(imageUrl) 또는 상단이미지(heroImageUrl, 16:9 로 자른 JPEG) 칸에 넣는다 */
  const uploadImage = async (file: File, field: "imageUrl" | "heroImageUrl" = "imageUrl") => {
    setUploading(field);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/admin/upload.php", {
        method: "POST", credentials: "include", body: fd,
      });
      const d = await res.json();
      if (d?.ok) {
        setPartyForm(prev => ({ ...prev, [field]: d.url }));
        setPartyFormDirty(true);
      } else {
        alert(d?.error || "업로드 실패");
      }
    } catch {
      alert("업로드 네트워크 오류");
    } finally {
      setUploading(null);
    }
  };

  /** 상단이미지 — 파일을 고르면 16:9 자르기 창을 연다 */
  const pickHeroFile = (file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { alert("JPG·PNG·WebP 파일만 올릴 수 있습니다."); return; }
    setHeroSourceFile(file);
    setHeroCropFile(file);
  };
  const applyHeroCrop = (blob: Blob) => {
    setHeroCropFile(null);
    uploadImage(new File([blob], "hero.jpg", { type: "image/jpeg" }), "heroImageUrl");
  };

  // Auth gate
  useEffect(() => {
    fetch("/api/admin/me.php", { cache: "no-store", credentials: "include" })
      .then(r => r.json())
      .then(d => {
        if (!d?.ok) { router.push("/admin8888/"); return; }
        setAuthChecked(true);
      })
      .catch(() => router.push("/admin8888/"));
  }, [router]);

  const loadAll = useCallback(async () => {
    const [u, b, c, co, g, m, p, v] = await Promise.all([
      fetch("/api/admin/users.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/bookings.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/coupons.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/company.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/gallery.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/memos.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/parties.php", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
      fetch("/api/admin/verifications.php?summary=1", { cache: "no-store", credentials: "include" }).then(r => r.json()).catch(() => ({})),
    ]);
    if (u?.users) setUsers(u.users);
    if (v?.ok) setVerifySummary({ pendingCount: Number(v.pendingCount) || 0, users: v.users ?? {} });
    if (b?.rows) setBookings(b.rows);
    // 미저장 쿠폰 편집 중(dirty)이면 자동 새로고침이 draft를 덮어쓰지 않도록 스킵
    if (c?.coupons && !couponsDirtyRef.current) setCoupons(Array.isArray(c.coupons) ? c.coupons : []);
    if (co?.company) setCompany(co.company);
    if (g?.items) setGallery(Array.isArray(g.items) ? g.items : []);
    if (m?.items) setMemos(Array.isArray(m.items) ? m.items : []);
    // 호스트(담당자) 매핑 — 관리자 전용 GET 응답에서만 노출.
    // host_name 은 전용 투표관리페이지에서 [투표시작] 시 관리자 아이디로 자동 기록됨 → 여기 표시.
    if (Array.isArray(p?.items)) {
      const hMap: Record<string, string> = {};
      for (const it of p.items) {
        if (it && it.id != null) {
          hMap[String(it.id)] = String(it.host_name ?? "");
        }
      }
      setHostMap(hMap);
      setAdminPartyRows(buildAdminPartyRows(p.items));
    }
  }, []);


  // 호스트 이름 인라인 편집 — 즉시 DB 반영
  const startEditHost = (partyId: string) => {
    setHostEditingId(partyId);
    setHostDraft(hostMap[partyId] ?? "");
  };
  const cancelEditHost = () => {
    setHostEditingId(null);
    setHostDraft("");
  };
  const saveEditHost = async () => {
    if (hostEditingId == null) return;
    const partyId = hostEditingId;
    const next = hostDraft.trim();
    // 클라이언트 1차 sanitize — 서버에서 동일 검증 재수행
    if (/[<>]/.test(next)) { alert("사용할 수 없는 문자가 포함돼있습니다."); return; }
    if (next.length > 100) { alert("호스트 이름이 너무 깁니다 (최대 100자)."); return; }
    const res = await fetch("/api/admin/parties.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_host", id: partyId, host_name: next }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "저장 실패"); return; }
    setHostMap(prev => ({ ...prev, [partyId]: d.host_name ?? next }));
    setHostEditingId(null);
    setHostDraft("");
  };

  // 업무 메모 — CRUD
  const createMemo = async () => {
    const content = memoNewContent.trim();
    if (!content) { alert("내용을 입력해주세요."); return; }
    const res = await fetch("/api/admin/memos.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", content, color: memoNewColor }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "저장 실패"); return; }
    setMemoNewOpen(false);
    setMemoNewContent("");
    setMemoNewColor(MEMO_COLORS[0]);
    await loadAll();
  };

  const startEditMemo = (m: MemoItem) => {
    setMemoEditingId(m.id);
    setMemoDraft(m.content);
  };

  const saveEditMemo = async () => {
    if (memoEditingId == null) return;
    const content = memoDraft.trim();
    if (!content) { alert("내용을 입력해주세요."); return; }
    const res = await fetch("/api/admin/memos.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", id: memoEditingId, content }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "저장 실패"); return; }
    setMemoEditingId(null);
    setMemoDraft("");
    await loadAll();
  };

  const updateMemoColor = async (id: number, color: string) => {
    const res = await fetch("/api/admin/memos.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", id, color }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "색상 변경 실패"); return; }
    setMemos(prev => prev.map(m => m.id === id ? { ...m, color } : m));
  };

  const deleteMemo = async (id: number) => {
    if (!confirm("이 메모를 삭제하시겠습니까?")) return;
    const res = await fetch("/api/admin/memos.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "삭제 실패"); return; }
    setMemos(prev => prev.filter(m => m.id !== id));
  };

  // 후기 갤러리 — 메인페이지 즉시 동기화 broadcast 헬퍼
  const broadcastGallery = () => {
    try { new BroadcastChannel("woollim_gallery").postMessage({ at: Date.now() }); } catch { }
  };

  const uploadGalleryImage = async (file: File) => {
    setGalleryUploading(true);
    try {
      const fd = new FormData();
      fd.append("image", file);
      const upRes = await fetch("/api/admin/upload-gallery.php", {
        method: "POST", credentials: "include", body: fd,
      });
      const upD = await upRes.json();
      if (!upD?.ok) { alert(upD?.error || "업로드 실패"); return; }

      // DB 등록
      const regRes = await fetch("/api/admin/gallery.php", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", image_path: upD.url, alt_text: "" }),
      });
      const regD = await regRes.json();
      if (!regD?.ok) { alert(regD?.error || "DB 등록 실패"); return; }

      broadcastGallery();
      await loadAll();
    } catch {
      alert("업로드 네트워크 오류");
    } finally {
      setGalleryUploading(false);
    }
  };

  const deleteGalleryItem = async (id: number, alt: string) => {
    if (!confirm(`이 갤러리 이미지를 삭제하시겠습니까?\n\n${alt || `#${id}`}`)) return;
    const res = await fetch("/api/admin/gallery.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "삭제 실패"); return; }
    setGallery(prev => prev.filter(g => g.id !== id));
    broadcastGallery();
    await loadAll();
  };

  const moveGalleryItem = async (id: number, direction: -1 | 1) => {
    const idx = gallery.findIndex(g => g.id === id);
    if (idx < 0) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= gallery.length) return;
    // 두 항목의 sort_order 값을 swap
    const next = [...gallery];
    const a = { ...next[idx], sort_order: gallery[swapIdx].sort_order };
    const b = { ...next[swapIdx], sort_order: gallery[idx].sort_order };
    next[idx] = swapIdx > idx ? b : a;
    next[swapIdx] = swapIdx > idx ? a : b;
    setGallery(next.sort((x, y) => x.sort_order - y.sort_order));

    const res = await fetch("/api/admin/gallery.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reorder",
        items: [
          { id: a.id, sort_order: a.sort_order },
          { id: b.id, sort_order: b.sort_order },
        ],
      }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "순서 변경 실패"); await loadAll(); return; }
    broadcastGallery();
  };

  const updateGalleryAlt = async (id: number, alt_text: string) => {
    const res = await fetch("/api/admin/gallery.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", id, alt_text }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "수정 실패"); return; }
    setGallery(prev => prev.map(g => g.id === id ? { ...g, alt_text } : g));
    broadcastGallery();
  };

  // 후기게시판 — 탭 진입 시 로드 (logs 탭과 동일 lazy-load 패턴)
  const loadReviews = useCallback(async () => {
    setReviewsLoading(true);
    try {
      const res = await fetch("/api/admin/reviews.php", { cache: "no-store", credentials: "include" });
      const d = await res.json();
      if (d?.ok) setReviews(Array.isArray(d.reviews) ? d.reviews : []);
    } finally {
      setReviewsLoading(false);
    }
  }, []);
  useEffect(() => { if (tab === "reviews" && authChecked) loadReviews(); }, [tab, authChecked, loadReviews]);

  const openReviewCreate = () => {
    setReviewEditId(null);
    setReviewForm({ gender: "여성", age_group: "", rating: 5, content: "" });
    setReviewFormOpen(true);
  };
  const openReviewEdit = (r: AdminReview) => {
    setReviewEditId(r.id);
    setReviewForm({ gender: r.gender, age_group: r.age_group, rating: r.rating, content: r.content });
    setReviewFormOpen(true);
  };
  const saveReview = async () => {
    const { gender, age_group, rating, content } = reviewForm;
    if (!gender) { alert("성별을 선택해주세요."); return; }
    if (!age_group.trim()) { alert("나이대를 입력해주세요."); return; }
    if (!content.trim()) { alert("내용을 입력해주세요."); return; }
    const res = await fetch("/api/admin/reviews.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        reviewEditId
          ? { action: "update", id: reviewEditId, gender, age_group: age_group.trim(), rating, content: content.trim() }
          : { action: "create", gender, age_group: age_group.trim(), rating, content: content.trim() }
      ),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "저장 실패"); return; }
    setReviewFormOpen(false);
    await loadReviews();
  };
  const deleteReview = async (id: number) => {
    if (!confirm("이 후기를 삭제하시겠습니까?")) return;
    const res = await fetch("/api/admin/reviews.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", id }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "삭제 실패"); return; }
    setReviews(prev => prev.filter(r => r.id !== id));
  };

  useEffect(() => { if (authChecked) loadAll(); }, [authChecked, loadAll]);

  // 운영 현황 팝업 — 진입(authChecked) 시 1회. 당일 '열지 않기' 했으면 스킵. (v7.0)
  const opsTodayKey = () => {
    const d = new Date(); const z = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  };
  useEffect(() => {
    if (!authChecked) return;
    try { if (localStorage.getItem("hide_admin_popup") === opsTodayKey()) return; } catch {}
    const d = new Date(); const z = (n: number) => String(n).padStart(2, "0");
    setOpsNow(`${opsTodayKey()} ${z(d.getHours())}:${z(d.getMinutes())}`);
    setShowOpsPopup(true);
    fetch("/api/admin/error-count.php", { cache: "no-store", credentials: "include" })
      .then(r => r.json()).then(j => { if (j?.ok) setOpsErrorCount(Number(j.count) || 0); }).catch(() => {});
    // 알리고 잔여 발송 가능 건수 (LMS 기준 — 이 앱의 알림 문자는 전부 LMS로 발송됨) — 조회 전용, 실패해도 무시
    fetch("/api/admin/sms-remain.php", { cache: "no-store", credentials: "include" })
      .then(r => r.json()).then(j => { if (j?.ok) setOpsSmsRemainLms(Number(j.lms) || 0); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authChecked]);

  // 시스템 에러 [확인] — 지금까지의 에러를 확인 처리(서버에 저장돼 다른 PC·관리자에도 반영). 이후 새로 생긴 에러만 다시 센다
  const ackOpsErrors = async () => {
    if (opsErrorAcking) return;
    if (!confirm(`시스템 에러 ${opsErrorCount}건을 확인 처리할까요?\n확인 뒤에는 새로 생기는 에러만 표시됩니다.`)) return;
    setOpsErrorAcking(true);
    try {
      const res = await fetch("/api/admin/error-count.php", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ack" }),
      });
      const d = await res.json();
      if (d?.ok) setOpsErrorCount(Number(d.count) || 0);
      else alert("확인 처리 중 오류가 발생했습니다." + (d?.error ? `\n(${d.error})` : ""));
    } catch {
      alert("확인 처리 중 오류가 발생했습니다.");
    } finally {
      setOpsErrorAcking(false);
    }
  };

  const closeOpsPopup = () => {
    if (opsHideToday) { try { localStorage.setItem("hide_admin_popup", opsTodayKey()); } catch {} }
    setShowOpsPopup(false);
  };

  // 실시간 동기화: 사용자가 마이페이지에서 프로필을 수정하면 관리자 화면도 새로고침 없이 즉시 반영
  // - focus / visibilitychange: 탭 활성화 시 즉시 갱신
  // - 30초 주기 폴링: 백그라운드에서도 최대 30초 내 반영
  useEffect(() => {
    if (!authChecked) return;
    const refresh = () => loadAll();
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = setInterval(refresh, 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(interval);
    };
  }, [authChecked, loadAll]);

  const handleLogout = async () => {
    await fetch("/api/admin/logout.php", { method: "POST", credentials: "include" });
    router.push("/admin8888/");
  };

  const approveBooking = async (email: string, bookingId: string) => {
    if (!confirm("이 예약을 '참가 확정 완료'로 처리하시겠습니까?\n\n파티의 성별 인원수가 +1 반영됩니다.\n(참가확정 인원이 정원을 모두 채우면 확정되지 않습니다)")) return;
    const res = await fetch("/api/admin/bookings.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve", email, bookingId }),
    });
    const d = await res.json();
    if (d?.ok) {
      // 파티 인원은 참가확정 인원 기준 — 다른 탭(메인/상세)의 partyCounts 즉시 갱신
      try { new BroadcastChannel("woollim_party_counts").postMessage({ at: Date.now() }); } catch { }
      alert("확정 처리 완료 (파티 인원 +1 반영)");
      await loadAll();
    }
    else alert(d?.error || "처리 실패");
  };

  // 무통장 입금 확인 — 실제 입금액 입력 모달을 먼저 띄운 뒤 제출 (v7.0)
  const confirmVBankBooking = (email: string, bookingId: string, defaultAmount: number) => {
    setVbankError("");
    setVbankModal({ email, bookingId, amount: String(defaultAmount) });
  };

  const submitVBankBooking = async () => {
    if (!vbankModal || vbankSubmitting) return;
    const digits = vbankModal.amount.replace(/[,\s원]/g, "");
    const paidAmount = Number(digits);
    if (!/^\d+$/.test(digits)) {
      setVbankError("올바른 금액을 숫자로 입력해주세요.");
      return;
    }
    setVbankSubmitting(true);
    try {
      const res = await fetch("/api/admin/bookings.php", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_vbank", email: vbankModal.email, bookingId: vbankModal.bookingId, paidAmount }),
      });
      const d = await res.json();
      if (d?.ok) {
        try { new BroadcastChannel("woollim_party_counts").postMessage({ at: Date.now() }); } catch { }
        // 카드결제와 동일 분기 — 프로필 미완성=결제완료(프로필 대기) / 완성=확정 대기 중 (v5.9)
        const label = d.status === "pending_approval" ? "확정 대기 중" : "결제완료(프로필 작성 대기)";
        setVbankModal(null);
        alert(`입금 확인 완료 — '${label}'으로 전환되었습니다. (파티 인원은 [참가확정] 때 반영됩니다)`);
        await loadAll();
      } else {
        setVbankError(d?.error || "입금 확인 처리 실패");
      }
    } finally {
      setVbankSubmitting(false);
    }
  };

  const cancelBooking = async (email: string, bookingId: string) => {
    if (!confirm("이 예약을 취소 처리하시겠습니까?\n\n해당 회원은 명단에서 [취소 완료]로 표시되며,\n참가확정된 예약이면 파티의 성별 인원수가 즉시 -1 차감됩니다.")) return;
    const res = await fetch("/api/admin/bookings.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", email, bookingId }),
    });
    const d = await res.json();
    if (d?.ok) {
      // 다른 탭(메인/상세)의 partyCounts 즉시 갱신
      try { new BroadcastChannel("woollim_party_counts").postMessage({ at: Date.now() }); } catch { }
      alert("취소 처리 완료");
      await loadAll();
    } else {
      alert(d?.error || "취소 처리 실패");
    }
  };

  // 카드결제 100% 환불 취소 (신규) — 취소 시기별 환불 규정 무시하고 결제금액 전액 즉시 Toss 취소.
  // 무통장 건은 백엔드에서 차단되므로 버튼 자체를 노출하지 않음(BookingTable 분기).
  const cancelBookingFullRefund = async (email: string, bookingId: string) => {
    if (!confirm("이 예약을 100% 환불 처리하시겠습니까?\n\n카드 결제 금액 전액이 취소 시기와 무관하게 토스페이먼츠로 즉시 환불되며,\n해당 회원은 명단에서 [취소 완료]로 표시되고 참가확정된 예약이면 파티의 성별 인원수가 즉시 -1 차감됩니다.")) return;
    const res = await fetch("/api/admin/bookings.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel_full_refund", email, bookingId }),
    });
    const d = await res.json();
    if (d?.ok) {
      try { new BroadcastChannel("woollim_party_counts").postMessage({ at: Date.now() }); } catch { }
      alert(`100% 환불 처리 완료 (환불 ₩${(d.refundAmount ?? 0).toLocaleString()})`);
      await loadAll();
    } else {
      alert(d?.error || "100% 환불 처리 실패");
    }
  };

  // 취소요청 승인(환불 처리) — 카드: Toss 취소 API / 무통장: 상태만 변경. 인원 카운트는 미변경 (v7.0)
  const approveCancelRequest = async (email: string, bookingId: string, isVbank: boolean) => {
    if (!confirm("환불을 진행하겠습니까?")) return;
    const res = await fetch("/api/admin/bookings.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve_refund", email, bookingId }),
    });
    const d = await res.json();
    if (d?.ok) {
      alert(isVbank
        ? `무통장 환불 완료 처리되었습니다. (환불 ₩${(d.refundAmount ?? 0).toLocaleString()})\n※ 인원 차감은 [예약/신청 현황]에서 [취소] 버튼으로 별도 처리해주세요.`
        : `카드 결제 취소(환불)가 완료되었습니다. (환불 ₩${(d.refundAmount ?? 0).toLocaleString()})\n※ 인원 차감은 [예약/신청 현황]에서 [취소] 버튼으로 별도 처리해주세요.`);
      await loadAll();
    } else {
      alert(d?.error || "환불 처리 실패");
    }
  };

  const deleteUser = async (email: string, name?: string) => {
    const who = name ? `${name} (${email})` : email;
    if (!confirm(`정말로 이 회원을 삭제하시겠습니까?\n\n대상: ${who}\n\n관련 데이터(예약, 프로필, 카트 등)가 모두 삭제됩니다.\n이 작업은 되돌릴 수 없습니다.`)) return;
    const res = await fetch("/api/admin/users.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", email }),
    });
    const d = await res.json();
    if (!d?.ok) { alert(d?.error || "삭제 실패"); return; }
    // 즉시 화면에서 제거 (낙관적 업데이트) + 서버 동기화
    setUsers(prev => prev.filter(u => u.email !== email));
    setBookings(prev => prev.filter(b => b.userEmail !== email));
    // 메인 페이지 '실시간 참여자' 등 다른 탭에 즉시 알림 → 캐시 무효화
    try {
      const ch = new BroadcastChannel("woollim_users");
      ch.postMessage({ type: "deleted", email, at: Date.now() });
      ch.close();
    } catch { }
    await loadAll();
    alert("회원 삭제 완료 — 홈페이지에 즉시 반영되었습니다.");
  };

  const saveCoupons = async () => {
    // 저장 전 검증 — 빈 코드 / 중복 코드는 서버(api/admin/coupons.php)가 조용히 버리고도
    // "저장 완료"로 응답해 쿠폰이 소리소문없이 사라지는 문제가 있어, 여기서 먼저 걸러서
    // 명확히 경고하고 저장 자체를 진행하지 않음 (행 번호는 화면에 보이는 순서 기준 1부터).
    const emptyRows = coupons
      .map((c, i) => ({ row: i + 1, empty: c.code.trim() === "" }))
      .filter(x => x.empty)
      .map(x => x.row);
    if (emptyRows.length > 0) {
      alert(`쿠폰 코드가 비어있는 항목이 있습니다 (${emptyRows.join(", ")}번째 행). 코드를 입력한 후 다시 저장해주세요.`);
      return;
    }

    const rowsByCode = new Map<string, number[]>();
    coupons.forEach((c, i) => {
      const code = c.code.trim().toUpperCase();
      const rows = rowsByCode.get(code) ?? [];
      rows.push(i + 1);
      rowsByCode.set(code, rows);
    });
    const duplicates = Array.from(rowsByCode.entries()).filter(([, rows]) => rows.length > 1);
    if (duplicates.length > 0) {
      const detail = duplicates.map(([code, rows]) => `"${code}" (${rows.join(", ")}번째 행)`).join(", ");
      alert(`쿠폰 코드가 중복되었습니다: ${detail}\n코드를 서로 다르게 수정한 후 다시 저장해주세요.`);
      return;
    }

    const res = await fetch("/api/admin/coupons.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", coupons }),
    });
    const d = await res.json();
    if (d?.ok) { couponsDirtyRef.current = false; alert("쿠폰 저장 완료"); setCoupons(d.coupons || []); }
    else alert("저장 실패");
  };

  const addCoupon = () => {
    couponsDirtyRef.current = true; // 저장 전까지 자동 새로고침이 이 draft를 덮어쓰지 않도록
    setCoupons(prev => [
      {
        code:          "",
        discount_type: "amount",
        amount:        10000,
        max_discount:  0,
        max_count:     0,
        maleAllowed:   true,
        femaleAllowed: true,
        expiresAt:     "",
        active:        true,
        createdAt:     new Date().toISOString(),
      },
      ...prev,
    ]);
  };
  const removeCoupon = async (idx: number) => {
    if (!confirm("이 쿠폰을 삭제하시겠습니까?")) return;
    const next = coupons.filter((_, i) => i !== idx);
    setCoupons(next);
    // 로컬 state만 지우면 30초 주기 자동 새로고침(loadAll)이 서버의 원래 목록으로 덮어써
    // 삭제가 되돌아가 보임 — 저장 버튼과 동일한 API로 즉시 서버에 반영.
    const res = await fetch("/api/admin/coupons.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", coupons: next }),
    });
    const d = await res.json();
    if (d?.ok) { couponsDirtyRef.current = false; setCoupons(d.coupons || next); }
    else { couponsDirtyRef.current = false; alert(d?.error || "쿠폰 삭제 저장 실패 — 다시 시도해주세요."); await loadAll(); }
  };
  const updateCoupon = (idx: number, patch: Partial<Coupon>) => {
    couponsDirtyRef.current = true; // 저장 전까지 자동 새로고침이 편집 중인 값을 덮어쓰지 않도록
    setCoupons(prev => prev.map((c, i) => i === idx ? { ...c, ...patch } : c));
  };

  const saveCompany = async () => {
    const res = await fetch("/api/admin/company.php", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company }),
    });
    const d = await res.json();
    if (d?.ok) {
      setCompany(d.company);
      // 다른 탭(메인/푸터 등)에 즉시 알림 — Footer가 BroadcastChannel + storage event를 listen 중
      try {
        const ch = new BroadcastChannel("woollim_company");
        ch.postMessage({ company: d.company, at: Date.now() });
        ch.close();
      } catch { }
      try { localStorage.setItem("woollim_company", JSON.stringify(d.company)); } catch { }
      alert("기업 정보 저장 완료 — 홈페이지에 즉시 반영되었습니다.");
    }
    else alert("저장 실패");
  };

  if (!authChecked) {
    return <div className="min-h-screen bg-gray-50 flex items-center justify-center"><p className="font-bold">인증 확인 중...</p></div>;
  }

  const filteredBookings = bookings.filter(b => {
    if (genderFilter !== "all" && b.userGender !== genderFilter) return false;
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    return true;
  });

  const TABS: { key: TabKey; label: string; icon: typeof Users }[] = [
    { key: "members", label: "회원 관리", icon: Users },
    { key: "bookings", label: "예약 / 신청 현황", icon: Ticket },
    { key: "parties", label: "파티 관리", icon: Calendar },
    { key: "coupons", label: "쿠폰 관리", icon: Tag },
    { key: "company", label: "기업 정보", icon: Building2 },
    { key: "hero", label: "메인이미지", icon: GalleryHorizontal },
    { key: "gallery", label: "현장스케치 관리", icon: ImageIcon },
    { key: "reviews", label: "후기게시판", icon: Star },
    { key: "logs", label: "로그 관리", icon: FileText },
    { key: "cancel_requests", label: "취소요청", icon: RotateCcw },
    { key: "verifications", label: "인증 심사", icon: BadgeCheck },
    { key: "paylinks", label: "결제 링크", icon: Link2 },
    { key: "memos", label: "업무 메모", icon: StickyNote },
  ];

  return (
    <div className="min-h-screen bg-gray-50 lg:flex">
      <meta name="robots" content="noindex, nofollow" />

      {/* lg 이상 — 좌측 고정 사이드바(로고 · 운영/콘텐츠/설정 메뉴 · 로그아웃). 메뉴 묶음은 MOBILE_MENU_GROUPS, 이름·아이콘은 TABS */}
      <aside className="hidden lg:flex lg:flex-col w-56 flex-shrink-0 sticky top-0 h-screen bg-brand-black text-white">
        <div className="flex items-center gap-2.5 h-16 px-5 border-b border-white/10 flex-shrink-0">
          <ShieldCheck size={20} className="text-brand-point" />
          <span className="font-black text-lg">어울림 관리자</span>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="관리 메뉴">
          {MOBILE_MENU_GROUPS.map(g => (
            <div key={g.label}>
              <p className="px-3 mb-1.5 text-xs font-bold text-white/75">{g.label}</p>
              <ul className="space-y-0.5">
                {g.keys.map(k => {
                  const t = TABS.find(x => x.key === k);
                  if (!t) return null;
                  const Icon = t.icon;
                  const active = tab === k;
                  return (
                    <li key={k}>
                      <button
                        type="button"
                        onClick={() => setTab(k)}
                        aria-current={active ? "page" : undefined}
                        className={`w-full h-10 flex items-center gap-2.5 px-3 rounded-lg text-sm font-bold text-left transition-colors ${
                          active ? "bg-white/10 text-brand-point" : "text-white/75 hover:text-white hover:bg-white/5"
                        }`}
                      >
                        <Icon size={16} className="flex-shrink-0" />
                        <span className="truncate">{t.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-white/10 flex-shrink-0">
          <button type="button" onClick={handleLogout} className="w-full h-10 flex items-center gap-2.5 px-3 rounded-lg text-sm font-bold text-white/75 hover:text-white hover:bg-white/10 transition-colors">
            <LogOut size={16} /> 로그아웃
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
      {/* Header — 모바일: [햄버거 + 현재 탭 이름] / [로그아웃], md~lg: 로고 + 가로 탭 바, lg 이상: 숨김(사이드바) */}
      <header className="bg-brand-black text-white sticky top-0 z-40 lg:hidden">
        <div className="max-w-7xl mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-3">
          <div className="md:hidden flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="관리 메뉴 열기"
              aria-expanded={mobileMenuOpen}
              className="w-11 h-11 -ml-2 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors flex-shrink-0"
            >
              <Menu size={22} />
            </button>
            <span className="font-black text-base truncate">{TABS.find(t => t.key === tab)?.label}</span>
          </div>
          <div className="hidden md:flex items-center gap-2.5">
            <ShieldCheck size={20} className="text-brand-point" />
            <span className="font-black text-base md:text-lg">어울림 관리자</span>
          </div>
          <button onClick={handleLogout} className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 px-3 md:px-4 py-2 rounded-lg text-sm font-bold transition-all min-h-11 md:min-h-0">
            <LogOut size={14} /> 로그아웃
          </button>
        </div>
        {/* Tabs — md 이상만 (모바일은 메뉴 시트) */}
        <nav className="hidden md:block border-t border-white/10 overflow-x-auto">
          <div className="max-w-7xl mx-auto px-4 md:px-6 flex gap-1 md:gap-2">
            {TABS.map(t => {
              const Icon = t.icon;
              const active = tab === t.key;
              return (
                <button key={t.key} onClick={() => setTab(t.key)}
                  className={`flex items-center gap-2 px-3 md:px-5 py-3 text-xs md:text-sm font-bold whitespace-nowrap transition-all border-b-2 ${active ? "border-brand-point text-brand-point" : "border-transparent text-white/75 hover:text-white"
                    }`}
                >
                  <Icon size={14} /> {t.label}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* 모바일 메뉴 시트 — 전체화면, 3열 그리드(운영·콘텐츠·설정). 누르면 기존 setTab 후 닫힘 */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[150] bg-brand-black text-white overflow-y-auto" role="dialog" aria-modal="true" aria-label="관리 메뉴">
          <div className="flex items-center justify-between h-16 px-4 border-b border-white/10">
            <span className="flex items-center gap-2 font-black text-base">
              <ShieldCheck size={20} className="text-brand-point" /> 어울림 관리자
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="메뉴 닫기"
              className="w-11 h-11 -mr-2 flex items-center justify-center rounded-lg hover:bg-white/10 transition-colors"
            >
              <X size={22} />
            </button>
          </div>
          <div className="px-4 py-5 space-y-6">
            {MOBILE_MENU_GROUPS.map(g => (
              <section key={g.label}>
                <h2 className="text-[13px] font-bold text-white/75 mb-2">{g.label}</h2>
                <div className="grid grid-cols-3 gap-2">
                  {g.keys.map(k => {
                    const t = TABS.find(x => x.key === k);
                    if (!t) return null;
                    const Icon = t.icon;
                    const active = tab === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => { setTab(k); setMobileMenuOpen(false); }}
                        aria-current={active ? "page" : undefined}
                        className={`min-h-[76px] flex flex-col items-center justify-center gap-1.5 rounded-xl px-1.5 py-3 text-[13px] font-bold text-center break-keep leading-tight transition-colors ${
                          active ? "bg-brand-point text-black" : "bg-white/10 text-white hover:bg-white/15"
                        }`}
                      >
                        <Icon size={22} />
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      <main className="max-w-7xl lg:max-w-[1440px] mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8">
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>

          {/* === 인증 심사 (사진 심사 · 직업 인증) === */}
          {tab === "verifications" && <VerificationReview onChanged={loadAll} />}
          {tab === "paylinks" && <PaylinkAdmin />}

          {/* === 회원 관리 === */}
          {tab === "members" && (() => {
            // 1) 혼인여부 필터 + 이름/연락처/이메일 통합 검색
            const q = memberSearch.trim().toLowerCase();
            const qDigits = q.replace(/\D/g, "");                // 연락처 매칭용 숫자만
            const filteredUsers = users.filter(u => {
              // 혼인여부
              if (memberMaritalFilter === "empty") {
                if ((u.marital_status ?? "").trim()) return false;
              } else if (memberMaritalFilter !== "all" && u.marital_status !== memberMaritalFilter) {
                return false;
              }
              // 검색어 (없으면 통과)
              if (q === "") return true;
              const name  = (u.name  ?? "").toLowerCase();
              const email = (u.email ?? "").toLowerCase();
              const phone = (u.phone ?? "").replace(/\D/g, "");
              if (name.includes(q) || email.includes(q)) return true;
              if (qDigits !== "" && phone.includes(qDigits)) return true;
              return false;
            });

            // 2) 가입일 최신순 (DESC) — 빈 값은 맨 뒤
            const sorted = [...filteredUsers].sort((a, b) => {
              const at = a.created_at ? new Date(a.created_at).getTime() : 0;
              const bt = b.created_at ? new Date(b.created_at).getTime() : 0;
              return bt - at;
            });

            return (
              <section>
                <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                  <div>
                    <h2 className="text-xl md:text-2xl font-black">회원 관리</h2>
                    <p className="text-sm text-gray-500 font-medium mt-1">
                      전체 가입 회원 {users.length}명 · 표시 {sorted.length}명
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 w-full md:w-auto md:flex md:items-center md:gap-3 md:flex-wrap">
                    {/* 통합 검색 — 이름 / 연락처 / 이메일 */}
                    <label className="flex items-center gap-2 w-full md:w-auto">
                      <span className="text-[13px] md:text-sm font-bold text-gray-500 w-14 md:w-auto flex-shrink-0">검색</span>
                      <input
                        type="text"
                        value={memberSearch}
                        onChange={e => setMemberSearch(e.target.value)}
                        placeholder="이름 / 연락처 / 이메일"
                        className="flex-1 min-w-0 md:flex-none md:w-64 px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point focus:border-brand-point outline-none min-h-11 md:min-h-0 md:h-10"
                        aria-label="회원 검색"
                      />
                      {memberSearch && (
                        <button
                          type="button"
                          onClick={() => setMemberSearch("")}
                          className="text-xs font-bold text-gray-500 hover:text-gray-700 transition-colors min-h-11 md:min-h-0 md:h-10"
                        >
                          초기화
                        </button>
                      )}
                    </label>
                    <label className="flex items-center gap-2 w-full md:w-auto">
                      <span className="text-[13px] md:text-sm font-bold text-gray-500 w-14 md:w-auto flex-shrink-0">혼인여부</span>
                      <select
                        aria-label="혼인여부 필터"
                        value={memberMaritalFilter}
                        onChange={e => setMemberMaritalFilter(e.target.value as "all" | "싱글" | "돌싱" | "empty")}
                        className="flex-1 md:flex-none px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white min-h-11 md:min-h-0 md:h-10"
                      >
                        <option value="all">전체</option>
                        <option value="싱글">싱글만</option>
                        <option value="돌싱">돌싱만</option>
                        <option value="empty">미입력</option>
                      </select>
                    </label>
                    <TestUsersTools users={users} onChanged={loadAll} />
                  </div>
                </div>
                <div className="hidden md:block bg-white rounded-2xl border border-gray-200 overflow-auto max-h-[calc(100vh-220px)]">
                  <table className="w-full text-sm whitespace-nowrap">
                    <thead className="bg-gray-50 text-gray-600 font-bold sticky top-0 z-10">
                      <tr>
                        {/* '#' 컬럼 제거, 가입일 최신순 정렬. 이름 칸은 맨 앞 + 가로 스크롤 때 고정 */}
                        {["이름", "성별", "혼인여부", "연락처", "이메일", "가입일", "지역", "직업", "사진", "직업 인증", "MBTI", "생년월일", "SNS", "관리"].map(h => (
                          <th key={h} className={`text-left px-3 py-3 ${h === "이름" ? "sticky left-0 z-20 bg-gray-50" : ""}`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map(u => {
                        // 관용성: DB legacy 값('single'/'divorced') 도 한글로 정규화
                        const rawMs = (u.marital_status ?? "").trim().toLowerCase();
                        const ms =
                          rawMs === "싱글" || rawMs === "single" || rawMs === "미혼" ? "싱글" :
                            rawMs === "돌싱" || rawMs === "divorced" ? "돌싱" :
                              "";
                        // 가입일 — YYYY-MM-DD HH:mm 형식, 빈 값은 '-'
                        const created = u.created_at
                          ? (() => {
                              const d = new Date(u.created_at);
                              if (isNaN(d.getTime())) return "-";
                              const pad = (n: number) => String(n).padStart(2, "0");
                              return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
                            })()
                          : "-";
                        return (
                          <tr key={u.id} className="border-t border-gray-100 even:bg-gray-50/50 hover:bg-brand-point/5">
                            <td className="px-3 py-3 font-bold text-brand-black sticky left-0 z-[1] bg-white">{u.name || <span className="text-gray-500 text-xs">미입력</span>}</td>
                            <td className="px-3 py-3">{u.gender || <span className="text-gray-500 text-xs">미입력</span>}</td>
                            <td className="px-3 py-3">
                              {ms === "싱글" ? (
                                <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-blue-100 text-blue-800">싱글</span>
                              ) : ms === "돌싱" ? (
                                <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-purple-100 text-purple-800">돌싱</span>
                              ) : (
                                <span className="text-gray-500 text-xs">미입력</span>
                              )}
                            </td>
                            <td className="px-3 py-3 tabular-nums">{u.phone ? formatPhoneKR(u.phone) : <span className="text-gray-500 text-xs">미입력</span>}</td>
                            <td className="px-3 py-3">
                              <span className="inline-block max-w-[200px] truncate align-middle" title={u.email}>{u.email}</span>
                              {u.role === "admin" && (
                                <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded text-xs font-black bg-red-100 text-red-700 align-middle">ADMIN</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-gray-500 tabular-nums">{created}</td>
                            <td className="px-3 py-3">{u.location || "-"}</td>
                            <td className="px-3 py-3">{u.job || "-"}</td>
                            {(() => {
                              const vs = verifySummary.users[String(u.id)];
                              const pc = vs ? PHOTO_COL[vs.photo] : undefined;
                              return (
                                <>
                                  <td className="px-3 py-3">{pc ? <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-black ${pc.tone}`}>{pc.label}</span> : <span className="text-gray-500 text-xs">미제출</span>}</td>
                                  <td className="px-3 py-3">{vs?.jobVerified ? <span className="inline-flex items-center gap-0.5 text-xs font-black text-brand-point-ink"><BadgeCheck size={12} /> {vs.jobLabel || "인증"}</span> : vs?.job === "pending" ? <span className="text-xs font-bold text-amber-700">심사 중</span> : <span className="text-gray-500 text-xs">-</span>}</td>
                                </>
                              );
                            })()}
                            <td className="px-3 py-3">{u.mbti || "-"}</td>
                            <td className="px-3 py-3">{u.birth_date || <span className="text-gray-500 text-xs">미입력</span>}</td>
                            <td className="px-3 py-3">{u.sns_provider || "일반"}</td>
                            <td className="px-3 py-3">
                              {u.role !== "admin" && (
                                <button
                                  type="button"
                                  onClick={() => setEditUser(u)}
                                  className="mr-1.5 inline-flex items-center gap-1 bg-white border border-gray-300 text-gray-700 hover:border-brand-black hover:text-brand-black px-2.5 py-1.5 rounded-lg text-xs font-black transition-colors min-h-11 md:min-h-0"
                                >
                                  <Pencil size={12} /> 정보 수정
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => deleteUser(u.email, u.name)}
                                className="inline-flex items-center gap-1 bg-white border border-danger text-danger hover:bg-danger hover:text-white px-2.5 py-1.5 rounded-lg text-xs font-black transition-colors min-h-11 md:min-h-0"
                              >
                                <Trash2 size={12} /> 삭제
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {sorted.length === 0 && <tr><td colSpan={14} className="text-center text-gray-500 py-8">{q ? `'${memberSearch}' 검색 결과 없음` : "데이터 없음"}</td></tr>}
                    </tbody>
                  </table>
                </div>

                {/* 모바일 카드 — 같은 sorted 배열·같은 삭제 핸들러 */}
                <div className="md:hidden space-y-3">
                  {sorted.map(u => {
                        // 관용성: DB legacy 값('single'/'divorced') 도 한글로 정규화
                        const rawMs = (u.marital_status ?? "").trim().toLowerCase();
                        const ms =
                          rawMs === "싱글" || rawMs === "single" || rawMs === "미혼" ? "싱글" :
                            rawMs === "돌싱" || rawMs === "divorced" ? "돌싱" :
                              "";
                        // 가입일 — YYYY-MM-DD HH:mm 형식, 빈 값은 '-'
                        const created = u.created_at
                          ? (() => {
                              const d = new Date(u.created_at);
                              if (isNaN(d.getTime())) return "-";
                              const pad = (n: number) => String(n).padStart(2, "0");
                              return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
                            })()
                          : "-";
                    return (
                      <div key={u.id} className="bg-white rounded-2xl border border-gray-200 p-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-base font-black mr-0.5">{u.name || <span className="text-[13px] font-medium text-gray-500">이름 미입력</span>}</span>
                          {u.gender && <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-gray-100 text-gray-700">{u.gender}</span>}
                          {ms === "싱글" ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-blue-100 text-blue-800">싱글</span>
                          ) : ms === "돌싱" ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-purple-100 text-purple-800">돌싱</span>
                          ) : (
                            <span className="text-xs text-gray-500">혼인여부 미입력</span>
                          )}
                          {u.role === "admin" && (
                            <span className="inline-block px-1.5 py-0.5 rounded text-xs font-black bg-red-100 text-red-700">ADMIN</span>
                          )}
                        </div>
                        <div className="mt-2 space-y-0.5 text-[13px]">
                          <p className="font-bold tabular-nums text-gray-800">{u.phone ? formatPhoneKR(u.phone) : <span className="font-medium text-gray-500">연락처 미입력</span>}</p>
                          <p className="text-gray-600 break-all">{u.email}</p>
                        </div>
                        <p className="mt-1.5 text-[13px] text-gray-600 break-keep">
                          {[u.location, u.job, u.mbti].filter(Boolean).join(" · ") || <span className="text-gray-500">지역·직업·MBTI 미입력</span>}
                        </p>
                        {(() => {
                          const vs = verifySummary.users[String(u.id)];
                          const pc = vs ? PHOTO_COL[vs.photo] : undefined;
                          return (
                            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-gray-600">
                              사진 {pc ? <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-black ${pc.tone}`}>{pc.label}</span> : <span className="text-gray-500">미제출</span>}
                              {vs?.jobVerified && <span className="inline-flex items-center gap-0.5 text-xs font-black text-brand-point-ink"><BadgeCheck size={12} /> 직업 인증 {vs.jobLabel}</span>}
                            </p>
                          );
                        })()}
                        <details className="group mt-1">
                          <summary className="min-h-11 inline-flex items-center gap-1 text-[13px] font-bold text-gray-600 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
                            더보기 <ChevronDown size={14} className="transition-transform group-open:rotate-180" />
                          </summary>
                          <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[13px] pb-1">
                            <dt className="text-gray-500">가입일</dt><dd className="tabular-nums">{created}</dd>
                            <dt className="text-gray-500">생년월일</dt><dd>{u.birth_date || <span className="text-gray-500">미입력</span>}</dd>
                            <dt className="text-gray-500">SNS</dt><dd>{u.sns_provider || "일반"}</dd>
                          </dl>
                        </details>
                        {u.role !== "admin" && (
                          <button
                            type="button"
                            onClick={() => setEditUser(u)}
                            className="mt-2 w-full min-h-11 inline-flex items-center justify-center gap-1.5 bg-gray-100 text-gray-800 hover:bg-gray-200 rounded-lg text-sm font-black transition-colors"
                          >
                            <Pencil size={14} /> 정보 수정
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteUser(u.email, u.name)}
                          className="mt-2 w-full min-h-11 inline-flex items-center justify-center gap-1.5 bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-700 rounded-lg text-sm font-black transition-colors"
                        >
                          <Trash2 size={14} /> 삭제
                        </button>
                      </div>
                    );
                  })}
                  {sorted.length === 0 && <p className="bg-white rounded-2xl border border-gray-200 text-center text-sm text-gray-500 py-8">{q ? `'${memberSearch}' 검색 결과 없음` : "데이터 없음"}</p>}
                </div>
                {editUser && (
                  <MemberEditModal member={editUser} onClose={() => setEditUser(null)} onSaved={loadAll} />
                )}
              </section>
            );
          })()}

          {/* === 예약 / 신청 현황 (파티별 그룹화 + 성별 분리) === */}
          {tab === "bookings" && (() => {
            // 신청자 정렬: 결제일 ASC (이른 결제 먼저)
            const sortByCreatedAsc = (a: BookingRow, b: BookingRow) =>
              (a.createdAt || "").localeCompare(b.createdAt || "");

            // 파티별로 그룹화 (status filter 적용)
            const byParty: Record<string, BookingRow[]> = {};
            for (const b of bookings) {
              if (statusFilter !== "all" && b.status !== statusFilter) continue;
              (byParty[b.partyId] = byParty[b.partyId] || []).push(b);
            }
            // 각 파티 신청자 결제일 ASC 정렬
            for (const pid in byParty) byParty[pid].sort(sortByCreatedAsc);

            // 월 옵션 — PARTIES.calendarDate 에서 unique YYYY-MM 추출 (DESC, 최신 월 먼저)
            const monthSet = new Set<string>();
            for (const p of PARTIES) {
              if (p.calendarDate && /^\d{4}-\d{2}/.test(p.calendarDate)) {
                monthSet.add(p.calendarDate.slice(0, 7));
              }
            }
            const monthOptions = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

            // 월 필터 적용 + calendarDate ASC 정렬 (이른 일정 먼저)
            const filteredParties = [...PARTIES]
              .filter(p => monthFilter === "all" || (p.calendarDate || "").startsWith(monthFilter))
              .sort((a, b) => a.calendarDate.localeCompare(b.calendarDate));
            const orderedPartyIds = filteredParties.map(p => p.id);

            // 월별 필터 기준 집계 — 선택된 월의 매칭파티에 속한 예약만 합산 (v8.2)
            const orderedPartyIdSet = new Set(orderedPartyIds);
            const monthBookings = bookings.filter(b => orderedPartyIdSet.has(b.partyId));

            // 월 라벨 헬퍼
            const labelMonth = (m: string) => {
              if (m === "all") return "전체 월";
              const [y, mm] = m.split("-");
              return `${y}년 ${parseInt(mm, 10)}월`;
            };

            return (
              <section>
                <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                  <div>
                    <h2 className="text-xl md:text-2xl font-black">예약 / 신청 현황</h2>
                    <p className="text-sm text-gray-500 font-medium mt-1">
                      <span className="font-bold text-brand-point-ink">{labelMonth(monthFilter)}</span> · 파티 {orderedPartyIds.length}개 · 전체 {monthBookings.length}건
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 w-full md:w-auto md:flex md:items-center md:flex-wrap">
                    <select value={monthFilter} onChange={e => setMonthFilter(e.target.value)}
                      className="w-full md:w-auto px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-bold bg-white text-brand-black min-h-11 md:min-h-0 md:h-10"
                      aria-label="월 필터">
                      <option value="all">전체 월</option>
                      {monthOptions.map(m => (
                        <option key={m} value={m}>{labelMonth(m)}</option>
                      ))}
                    </select>
                    <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
                      className="w-full md:w-auto px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white min-h-11 md:min-h-0 md:h-10" aria-label="상태 필터">
                      <option value="all">전체 상태</option>
                      <option value="paid_pending_profile">결제완료(프로필 대기)</option>
                      <option value="pending_approval">확정 대기 중</option>
                      <option value="confirmed">참가 확정 완료</option>
                      <option value="completed">모임종료</option>
                    </select>
                  </div>
                </div>

                {/* 통계 요약 — 월별 필터 기준 집계. 순서: 입금 확인 중 → 결제완료 → 확정 대기중 → 참가 확정 완료 → 전체 (v8.2) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 md:gap-4 mb-5 md:mb-6">
                  {[
                    { key: "vbank_pending", label: "입금 확인 중(무통장)", icon: CreditCard },
                    { key: "paid_pending_profile", label: "결제완료", icon: AlertTriangle },
                    { key: "pending_approval", label: "확정 대기중", icon: Clock },
                    { key: "confirmed", label: "참가 확정 완료", icon: CheckCircle2 },
                    { key: "all", label: "전체", icon: Ticket },
                  ].map(s => {
                    const count = s.key === "all" ? monthBookings.length : monthBookings.filter(b => b.status === s.key).length;
                    const Icon = s.icon;
                    return (
                      <div key={s.key} className="bg-white rounded-xl border border-gray-200 p-3 md:p-4">
                        <div className="flex items-center gap-2 text-gray-500 md:text-gray-600 text-[13px] md:text-sm font-bold mb-1.5"><Icon size={13} /> {s.label}</div>
                        <p className="text-xl md:text-2xl font-black">{count}</p>
                      </div>
                    );
                  })}
                </div>

                {orderedPartyIds.length === 0 && (
                  <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center text-gray-500">
                    등록된 파티가 없습니다. [파티 관리] 탭에서 먼저 등록해주세요.
                  </div>
                )}

                <div className="space-y-6 md:space-y-8">
                  {orderedPartyIds.map(pid => {
                    const party = PARTIES.find(p => p.id === pid);
                    const partyRows = byParty[pid] || [];
                    // 테이블 표시용 — 취소건 포함 (line-through 로 시각 구분)
                    const males = partyRows.filter(r => r.userGender === "남성");
                    const females = partyRows.filter(r => r.userGender === "여성");
                    // 인원 카운트용 — 'cancelled' 제외 (paid_pending_profile / pending_approval / confirmed / completed 만 합산)
                    const activeMales   = males  .filter(r => r.status !== "cancelled").length;
                    const activeFemales = females.filter(r => r.status !== "cancelled").length;
                    const activeTotal   = activeMales + activeFemales;
                    // 취소건 제외한 결제 합계
                    const totalRevenue = partyRows
                      .filter(r => r.status !== "cancelled")
                      .reduce((sum, r) => sum + (r.total ?? party?.price ?? 0), 0);
                    const expanded = drawerPartyId === pid;
                    const togglePanel = () => setDrawerPartyId(expanded ? null : pid);
                    return (
                      <div
                        key={pid}
                        className="bg-white rounded-2xl border-2 border-brand-point/20 overflow-hidden transition-all duration-300 hover:border-brand-point hover:shadow-md"
                      >
                        {/* 파티 헤더 — 클릭 시 카드 하단으로 인라인 확장(슬라이드 다운). 호스트 편집·투표 제어는 stopPropagation 으로 격리 */}
                        <div
                          tabIndex={0}
                          onClick={togglePanel}
                          onKeyDown={e => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              togglePanel();
                            }
                          }}
                          aria-label={`${party?.title ?? `파티 #${pid}`} 신청자 명단 ${expanded ? "접기" : "펼치기"}`}
                          className="bg-gradient-to-r from-brand-point/10 to-white px-5 md:px-7 py-4 md:py-5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-point focus-visible:ring-inset lg:flex lg:flex-wrap lg:items-center lg:gap-x-6"
                        >
                          {/*
                            제목 행 — 데스크톱 가로 정렬 / 모바일 세로 적층
                              · 모바일 (< md): flex-col, 우측 그룹이 제목 아래 위치
                              · 데스크톱 (≥ md): flex-row + items-center + justify-between
                              · gap-3 (모바일) / gap-4 (데스크톱)
                          */}
                          {/* lg 이상: 제목 행과 인원 행을 한 줄로 — 종류·제목·일시·결제 금액·호스트 → 오른쪽 끝 남/여 인원·펼치기 */}
                          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 md:gap-4 lg:flex-1 lg:min-w-0">
                            {/*
                              좌측 — 제목 / 날짜 / 매출액
                              · md:flex-1 min-w-0 : 데스크톱에서 가용 공간 채움 + 안전한 줄임 처리
                              · items-center      : 한 줄 / 두 줄 모두 수직 중앙
                              · flex-wrap         : 좁은 데스크톱에서 자연 wrap (호스트 그룹 영역 보호)
                            */}
                            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap min-w-0 md:flex-1">
                              {party && <PartyTypeBadge type={partyTypeOf(party)} />}
                              <h3 className="text-lg md:text-2xl font-black text-brand-black break-keep">{party?.title ?? `파티 #${pid}`}</h3>
                              <span className="text-[13px] md:text-sm text-gray-500 font-bold whitespace-nowrap">{party?.dateString ?? ""}</span>
                              <span className="text-base md:text-xl font-black text-brand-black whitespace-nowrap">
                                (총 결제 금액: {totalRevenue.toLocaleString()}원)
                              </span>
                            </div>
                            {/* 우측 그룹 — 호스트(담당자) 정보. 투표 제어 UI 는 전용 투표관리페이지로 이관됨.
                                카드 클릭(드로어 열기) 버블링을 stopPropagation 으로 차단해 호스트 편집이 독립 동작. */}
                            <div
                              onClick={e => e.stopPropagation()}
                              onKeyDown={e => e.stopPropagation()}
                              className="flex flex-row items-center gap-2 flex-wrap flex-shrink-0"
                            >
                              {/* 호스트 인라인 편집 */}
                              {hostEditingId === pid ? (
                                <div className="inline-flex items-center gap-1 bg-white border border-brand-point rounded-lg px-2 py-1 shadow-sm">
                                  <span className="text-[13px] md:text-sm font-bold text-gray-500 whitespace-nowrap">호스트:</span>
                                  <input
                                    autoFocus
                                    type="text"
                                    value={hostDraft}
                                    onChange={e => setHostDraft(e.target.value)}
                                    onKeyDown={e => {
                                      if (e.key === "Enter") { e.preventDefault(); saveEditHost(); }
                                      if (e.key === "Escape") { e.preventDefault(); cancelEditHost(); }
                                    }}
                                    maxLength={100}
                                    placeholder="이름 입력 (비우면 '없음')"
                                    className="text-base md:text-xs md:text-sm font-bold outline-none border-none bg-transparent w-32 md:w-40 min-h-11 md:min-h-0"
                                    aria-label={`파티 #${pid} 호스트 이름 편집`}
                                  />
                                  <button type="button" onClick={saveEditHost}
                                    className="p-1 bg-brand-black text-white hover:bg-brand-point hover:text-black rounded transition-colors min-h-11 md:min-h-0"
                                    aria-label="저장" title="Enter — 저장">
                                    <Save size={11} />
                                  </button>
                                  <button type="button" onClick={cancelEditHost}
                                    className="p-1 hover:bg-gray-100 rounded text-gray-500 transition-colors min-h-11 md:min-h-0"
                                    aria-label="취소" title="Esc — 취소">
                                    <X size={11} />
                                  </button>
                                </div>
                              ) : (
                                <button type="button" onClick={() => startEditHost(pid)}
                                  className="inline-flex items-center gap-1 bg-white border border-gray-200 hover:border-brand-point hover:bg-brand-point/5 rounded-lg px-2.5 py-1 text-xs font-bold text-gray-700 transition-colors group min-h-11 md:min-h-0"
                                  title="클릭하여 호스트 이름 편집 (관리자 전용)"
                                >
                                  <span className="text-gray-500">호스트:</span>
                                  <span className={hostMap[pid] ? "text-brand-black" : "text-gray-500"}>
                                    {hostMap[pid] || "없음"}
                                  </span>
                                  <Pencil size={10} className="text-gray-500 group-hover:text-brand-point-ink transition-colors" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="flex gap-3 md:gap-4 mt-2 lg:mt-0 lg:flex-shrink-0 text-[13px] md:text-sm items-center">
                            {/* 카운트는 cancelled 제외 (실제 참가 인원). 취소자는 아래 테이블에 line-through 로 보존 노출. */}
                            <span className="font-bold text-info">남성 {activeMales}명</span>
                            <span className="font-bold text-rose-500">여성 {activeFemales}명</span>
                            <span className="font-bold text-gray-500">총 {activeTotal}명</span>
                            <span className="ml-auto inline-flex items-center gap-1 text-[13px] md:text-sm font-bold text-brand-point-ink/85 whitespace-nowrap">
                              {expanded ? "신청자 명단 접기" : "신청자 명단 펼치기"}
                              <ChevronDown
                                size={14}
                                className={`transition-transform duration-300 ${expanded ? "rotate-180" : ""}`}
                                aria-hidden="true"
                              />
                            </span>
                          </div>
                          {/* 참가 구성 파티 — 회차별 남/여 인원/정원 (명세 7-2) */}
                          {(adminPartyRows[pid]?.sessions?.length ?? 0) > 0 && (
                            <p className="mt-1.5 lg:basis-full text-[13px] md:text-sm font-bold text-gray-700 break-keep" data-testid="session-counts">{sessionCountsLine(adminPartyRows[pid].sessions, partyRows)}</p>
                          )}
                        </div>

                        {/* 신청자 명단 인라인 확장 패널 — 카드 하단으로 슬라이드 다운 (duration-300, height + opacity) */}
                        <AnimatePresence initial={false}>
                          {expanded && (
                            <motion.div
                              key="panel"
                              id={`bookings-panel-${pid}`}
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                              {/* 장소·대상 정보 strip + 닫기 버튼 — 헤더 4종 정보 중 본 헤더에서 누락된 항목 보완 */}
                              <div className="bg-brand-point/5 border-t border-brand-point/15 px-5 md:px-7 py-2.5 flex items-center justify-between gap-3 text-xs md:text-sm flex-wrap">
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                                  <span className="text-gray-500 font-bold whitespace-nowrap">장소</span>
                                  <span className="font-bold text-brand-black truncate">{party?.location ?? "-"}</span>
                                  <span className="text-gray-500">|</span>
                                  <span className="text-gray-500 font-bold whitespace-nowrap">대상</span>
                                  <span className="font-bold text-brand-black truncate">{party?.target ?? "-"}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setDrawerPartyId(null)}
                                  className="inline-flex items-center gap-1 text-gray-500 hover:text-brand-black hover:bg-white px-2 py-1 rounded transition-colors duration-300 font-bold flex-shrink-0 min-h-11 md:min-h-0"
                                  aria-label="신청자 명단 닫기"
                                >
                                  <X size={13} /> 닫기
                                </button>
                              </div>
                              {/* 본문 — 기존 BookingTable 그대로 (취소/참가확정 핸들러 무변경) */}
                              <BookingTable label="남성 신청자" toneClass="bg-info/10 text-info" rows={males} party={party} remarks={remarksByBookingId}onApprove={approveBooking} onCancel={cancelBooking} onConfirmVBank={confirmVBankBooking} onFullRefund={cancelBookingFullRefund} showOption={(adminPartyRows[pid]?.options?.length ?? 0) > 0} />
                              <BookingTable label="여성 신청자" toneClass="bg-rose-100 text-rose-700" rows={females} party={party} remarks={remarksByBookingId}onApprove={approveBooking} onCancel={cancelBooking} onConfirmVBank={confirmVBankBooking} onFullRefund={cancelBookingFullRefund} showOption={(adminPartyRows[pid]?.options?.length ?? 0) > 0} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {/* === 파티 관리 === */}
          {tab === "parties" && (() => {
            // 월 옵션 — PARTIES.calendarDate 에서 unique YYYY-MM 추출 (DESC, 최신 월 먼저)
            const monthSet = new Set<string>();
            for (const p of PARTIES) {
              if (p.calendarDate && /^\d{4}-\d{2}/.test(p.calendarDate)) {
                monthSet.add(p.calendarDate.slice(0, 7));
              }
            }
            const partyMonthOptions = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
            const labelMonth = (m: string) => {
              if (m === "all") return "전체 월";
              const [y, mm] = m.split("-");
              return `${y}년 ${parseInt(mm, 10)}월`;
            };
            // 월 필터 적용 + calendarDate ASC 정렬 (빈 값은 맨 뒤)
            const filteredParties = [...PARTIES]
              .filter(p => partyTypeFilter === "all" || partyTypeOf(p) === partyTypeFilter)
              .filter(p => partyMonthFilter === "all" || (p.calendarDate || "").startsWith(partyMonthFilter))
              .sort((a, b) => {
                const ac = a.calendarDate || "";
                const bc = b.calendarDate || "";
                if (!ac && !bc) return 0;
                if (!ac) return 1;
                if (!bc) return -1;
                return ac.localeCompare(bc);
              });
            return (
            <section className="pb-20 md:pb-0">
              <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                <div className="min-w-0">
                  <h2 className="text-xl md:text-2xl font-black">파티 관리</h2>
                  <p className="text-sm text-gray-500 font-medium mt-1">
                    <span className="font-bold text-brand-point-ink">{labelMonth(partyMonthFilter)}</span> · 노출 {filteredParties.length}건 · 전체 {PARTIES.length}건 · 등록/수정/삭제 시 메인페이지·달력 즉시 반영
                  </p>
                </div>
                {/* 우측 컨트롤 — 종류 필터 + 월 필터 + 신규 등록. 모바일에서 자연 wrap, 갭 일정 유지 */}
                <div className="grid grid-cols-2 gap-2 w-full md:w-auto md:flex md:items-center md:flex-wrap md:justify-end">
                  <select
                    value={partyTypeFilter}
                    onChange={e => setPartyTypeFilter(e.target.value as "all" | PartyType)}
                    aria-label="파티 종류 필터"
                    className="w-full md:w-auto px-3 py-2.5 rounded-lg border border-gray-200 text-base md:text-sm font-bold bg-white text-brand-black focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0 md:h-10"
                  >
                    <option value="all">전체</option>
                    {PARTY_TYPES.map(t => <option key={t} value={t}>{PARTY_TYPE_ADMIN_LABELS[t]}</option>)}
                  </select>
                  <select
                    value={partyMonthFilter}
                    onChange={e => setPartyMonthFilter(e.target.value)}
                    aria-label="파티 월 필터"
                    className="w-full md:w-auto px-3 py-2.5 rounded-lg border border-gray-200 text-base md:text-sm font-bold bg-white text-brand-black focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0 md:h-10"
                  >
                    <option value="all">전체 월</option>
                    {partyMonthOptions.map(m => (
                      <option key={m} value={m}>{labelMonth(m)}</option>
                    ))}
                  </select>
                  {/* 모바일: 화면 하단 고정 전체폭 버튼 / md 이상: 필터 옆 (같은 버튼 하나) */}
                  <button onClick={openPartyCreate}
                    className="fixed bottom-3 inset-x-4 z-30 min-h-12 justify-center text-base shadow-lg md:static md:inset-auto md:z-auto md:min-h-0 md:h-10 md:justify-start md:text-sm md:shadow-none inline-flex items-center gap-2 bg-brand-point text-brand-black px-4 py-2.5 rounded-lg font-black hover:brightness-95 transition-all whitespace-nowrap">
                    <Plus size={14} /> 신규 등록
                  </button>
                </div>
              </div>
              <div className="hidden md:block bg-white rounded-2xl border border-gray-200 overflow-auto max-h-[calc(100vh-220px)]">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead className="bg-gray-50 text-gray-600 font-bold sticky top-0 z-10">
                    <tr>
                      {/* '태그' 컬럼 제거 — 주제별/일정별/지역별 등 카테고리 태그는 UI 노출 X.
                          데이터(p.tag)는 보존 — 파티 등록/수정 폼 / 홈 카테고리 필터에서 계속 활용.
                          금액·인원은 오른쪽 정렬, 액션 칸은 오른쪽 끝 고정 폭(가로 스크롤 때도 보임) */}
                      {["#", "종류", "이미지", "제목", "일시", "장소", "대상", "참가비", "정원(남/여)", "액션"].map(h => (
                        <th key={h} className={`px-3 py-3 ${h === "참가비" || h === "정원(남/여)" ? "text-right" : "text-left"} ${h === "액션" ? "w-[196px] sticky right-0 z-20 bg-gray-50" : ""}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredParties.map(p => (
                      <tr key={p.id} className="border-t border-gray-100 even:bg-gray-50/50 hover:bg-brand-point/5">
                        <td className="px-3 py-3 font-bold text-gray-500">{p.id}</td>
                        <td className="px-3 py-3"><PartyTypeBadge type={partyTypeOf(p)} /></td>
                        <td className="px-3 py-3">
                          {p.imageUrl
                            ? <img src={p.imageUrl} alt="" className="w-12 h-9 object-cover rounded" />
                            : <div className="w-12 h-9 bg-gray-100 rounded flex items-center justify-center text-gray-500"><ImageIcon size={14} /></div>}
                        </td>
                        <td className="px-3 py-3 font-bold text-brand-black">
                          {p.title}
                          {(adminPartyRows[p.id]?.couponDisabled ?? p.couponDisabled) && (
                            <span className="ml-1.5 inline-block align-middle px-1.5 py-0.5 rounded bg-gray-100 border border-gray-200 text-gray-600 text-xs font-bold">쿠폰불가</span>
                          )}
                          {/* 모집 상태 칩 + [모집 마감]/[마감 해제]/[다시 자동 마감으로] (docs/specs/party-recruit-close-cancel.md 5장) */}
                          <div className="mt-1 flex flex-wrap items-start gap-1.5 font-normal">
                            <RecruitChip party={p} />
                            <RecruitButtons party={p} compact onChanged={loadAll} />
                          </div>
                        </td>
                        <td className="px-3 py-3 text-gray-600">{p.dateString}</td>
                        <td className="px-3 py-3 text-gray-600 max-w-[200px] truncate" title={p.location}>{p.location}</td>
                        <td className="px-3 py-3 text-gray-600">{p.target}</td>
                        {(() => {
                          // 참가 구성이 있으면 "항목 3개 · ₩30,000~" / 회차별 정원 "1부 20/20명 · 2부 15/15명" (명세 7-2)
                          const ar = adminPartyRows[p.id];
                          if (ar?.options?.length) {
                            return (<>
                              <td className="px-3 py-3 text-right tabular-nums font-black text-brand-point-ink">항목 {ar.options.length}개 · ₩{optionsMinPrice(ar.options).toLocaleString()}~</td>
                              <td className="px-3 py-3 text-right tabular-nums text-gray-600">{ar.sessions.map(s => `${s.name} ${s.maleStock}/${s.femaleStock}명`).join(" · ")}</td>
                            </>);
                          }
                          // 할인 파티 — [배지] 할인가(빨강), 아래 줄 정가 취소선 (docs/specs/party-discount-rate.md 10장)
                          const rate = listDiscountRate(p);
                          return (<>
                            {rate > 0 ? (
                              <td className="px-3 py-3 text-right" data-testid="admin-discount-price">
                                <div className="inline-flex items-center gap-1.5">
                                  <DiscountBadge rate={rate} />
                                  <span className="font-black text-discount tabular-nums">{listPriceText(p, rate)}</span>
                                </div>
                                <div className="text-[12px] text-[#9ca3af] line-through tabular-nums">{listPriceText(p, 0)}</div>
                              </td>
                            ) : (
                              <td className="px-3 py-3 text-right tabular-nums font-black text-brand-point-ink">₩{p.price.toLocaleString()}</td>
                            )}
                            <td className="px-3 py-3 text-right tabular-nums text-gray-600">{p.maleStock}명 / {p.femaleStock}명</td>
                          </>);
                        })()}
                        <td className="px-3 py-3 w-[196px] sticky right-0 z-[1] bg-white">
                          <div className="flex gap-2">
                            <a href={`/party/${p.id}/`} target="_blank" rel="noopener noreferrer" className="bg-white border border-gray-200 text-brand-black px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-gray-50 transition-all">
                              보기
                            </a>
                            <button onClick={() => openPartyEdit(p.id)} className="bg-brand-black text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-brand-point hover:text-black transition-all min-h-11 md:min-h-0">
                              <Pencil size={11} className="inline mr-1" />수정
                            </button>
                            <button onClick={() => deleteParty(p.id)} className="bg-white border border-danger text-danger px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-danger hover:text-white transition-all min-h-11 md:min-h-0">
                              <Trash2 size={11} className="inline mr-1" />삭제
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredParties.length === 0 && (
                      <tr><td colSpan={10} className="text-center text-gray-500 py-8">
                        {PARTIES.length === 0
                          ? "등록된 파티 없음"
                          : `${labelMonth(partyMonthFilter)}${partyTypeFilter !== "all" ? ` · ${PARTY_TYPE_ADMIN_LABELS[partyTypeFilter]}` : ""}에 등록된 파티 없음`}
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* 모바일 카드 — 같은 filteredParties·같은 수정/삭제 핸들러 */}
              <div className="md:hidden space-y-3">
                {filteredParties.map(p => {
                  const ar = adminPartyRows[p.id];
                  return (
                    <div key={p.id} className="bg-white rounded-2xl border border-gray-200 p-4">
                      <div className="flex gap-3">
                        {p.imageUrl
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={p.imageUrl} alt="" className="w-16 h-16 object-cover rounded-lg flex-shrink-0" />
                          : <div className="w-16 h-16 bg-gray-100 rounded-lg flex items-center justify-center text-gray-500 flex-shrink-0"><ImageIcon size={18} /></div>}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <PartyTypeBadge type={partyTypeOf(p)} />
                            {(ar?.couponDisabled ?? p.couponDisabled) && (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-gray-100 border border-gray-200 text-gray-600 text-xs font-bold">쿠폰불가</span>
                            )}
                            <a href={`/party/${p.id}/`} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center min-h-11 -my-3 px-1 text-xs font-bold text-gray-500 underline underline-offset-2">#{p.id} 보기</a>
                          </div>
                          <p className="mt-1 text-[15px] font-black leading-snug break-keep">{p.title}</p>
                          <p className="mt-0.5 text-[13px] text-gray-600 break-keep">{p.dateString}</p>
                          <p className="text-[13px] text-gray-600 break-keep">{p.location}</p>
                          <div className="mt-1.5 flex flex-wrap items-start gap-1.5">
                            <RecruitChip party={p} />
                            <RecruitButtons party={p} compact onChanged={loadAll} />
                          </div>
                        </div>
                      </div>
                      <dl className="mt-3 bg-gray-50 rounded-xl p-3 grid grid-cols-[52px_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-[13px]">
                        {ar?.options?.length ? (<>
                          <dt className="text-gray-500">참가비</dt>
                          <dd className="font-black text-brand-point-ink">항목 {ar.options.length}개 · ₩{optionsMinPrice(ar.options).toLocaleString()}~</dd>
                          <dt className="text-gray-500">정원</dt>
                          <dd className="text-gray-700 break-keep">{ar.sessions.map(s => `${s.name} ${s.maleStock}/${s.femaleStock}명`).join(" · ")}</dd>
                        </>) : (<>
                          <dt className="text-gray-500">참가비</dt>
                          {listDiscountRate(p) > 0 ? (
                            // 할인 파티 — 할인가(빨강) + 배지, 아래 줄 정가 취소선
                            <dd className="min-w-0 tabular-nums" data-testid="admin-discount-price">
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <span className="font-black text-discount">{listPriceText(p, listDiscountRate(p))}</span>
                                <DiscountBadge rate={listDiscountRate(p)} />
                              </span>
                              <span className="block text-[12px] text-[#9ca3af] line-through">{listPriceText(p, 0)}</span>
                            </dd>
                          ) : (
                            <dd className="font-black text-brand-point-ink tabular-nums">
                              {p.priceMale || p.priceFemale
                                ? `남 ₩${(p.priceMale ?? p.price).toLocaleString()} / 여 ₩${(p.priceFemale ?? p.price).toLocaleString()}`
                                : `₩${p.price.toLocaleString()}`}
                            </dd>
                          )}
                          <dt className="text-gray-500">정원</dt>
                          <dd className="text-gray-700">남 {p.maleStock}명 / 여 {p.femaleStock}명</dd>
                        </>)}
                        <dt className="text-gray-500">대상</dt>
                        <dd className="text-gray-700 break-keep">{p.target}</dd>
                      </dl>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <button onClick={() => openPartyEdit(p.id)} className="col-span-2 min-h-11 inline-flex items-center justify-center gap-1.5 bg-brand-black text-white rounded-lg text-sm font-bold hover:bg-brand-point hover:text-black transition-all">
                          <Pencil size={14} /> 수정
                        </button>
                        <button onClick={() => deleteParty(p.id)} className="min-h-11 inline-flex items-center justify-center gap-1.5 bg-red-50 text-danger rounded-lg text-sm font-bold hover:bg-danger hover:text-white transition-all">
                          <Trash2 size={14} /> 삭제
                        </button>
                      </div>
                    </div>
                  );
                })}
                {filteredParties.length === 0 && (
                  <p className="bg-white rounded-2xl border border-gray-200 text-center text-sm text-gray-500 py-8">
                    {PARTIES.length === 0
                      ? "등록된 파티 없음"
                      : `${labelMonth(partyMonthFilter)}${partyTypeFilter !== "all" ? ` · ${PARTY_TYPE_ADMIN_LABELS[partyTypeFilter]}` : ""}에 등록된 파티 없음`}
                  </p>
                )}
              </div>


              {/* CRUD Modal — 헤더/푸터 고정, 내부 스크롤로 상단 잘림 방지
                   외부 클릭으로는 닫히지 않음 (오직 [X]/[취소] 버튼만 onClose 트리거)
                   onInput/onChange 버블링으로 dirty 자동 추적 */}
              {partyEditMode && (
                <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
                  <div
                    className="bg-white rounded-none md:rounded-2xl shadow-2xl w-full h-[100dvh] md:h-auto max-w-none md:max-w-3xl lg:max-w-5xl max-h-none md:max-h-[92vh] flex flex-col overflow-hidden"
                    onInput={() => setPartyFormDirty(true)}
                    onChange={() => setPartyFormDirty(true)}
                  >
                    {/* 고정 헤더 */}
                    <div className="bg-white border-b border-gray-200 px-4 md:px-7 py-2 md:py-4 flex items-center justify-between gap-2 flex-shrink-0">
                      <h3 className="font-black text-base md:text-lg truncate">{partyEditMode === "create" ? "신규 파티 등록" : `파티 수정 #${partyForm.id}`}</h3>
                      <button onClick={closePartyForm} className="w-11 h-11 -mr-2 flex items-center justify-center flex-shrink-0 rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-50" aria-label="닫기"><X size={22} /></button>
                    </div>
                    {/* 탭 — [기본 정보] [상세페이지 안내]. 저장 버튼은 하나로 두 탭 내용을 함께 저장 */}
                    <div className="flex border-b border-gray-200 px-4 md:px-7 flex-shrink-0" role="tablist">
                      {([["basic", "기본 정보"], ["detail", "상세페이지 안내"]] as const).map(([k, label]) => (
                        <button key={k} type="button" role="tab" aria-selected={partyModalTab === k}
                          onClick={() => setPartyModalTab(k)}
                          className={`flex-1 md:flex-none px-3 md:px-4 py-3 text-sm font-black -mb-px border-b-2 transition-colors ${partyModalTab === k ? "border-brand-point text-brand-black" : "border-transparent text-gray-500 hover:text-gray-700"} min-h-11 md:min-h-0`}>
                          {label}
                        </button>
                      ))}
                    </div>
                    {/* 스크롤 가능한 본문 */}
                    <div className="flex-1 overflow-y-auto overscroll-contain p-4 md:p-7 space-y-4">
                      {/* 수정 화면 상단 — 모집 상태와 [모집 마감]/[마감 해제] (docs/specs/party-recruit-close-cancel.md 5장) */}
                      {partyEditMode === "edit" && editingParty && <RecruitBar party={editingParty} onChanged={loadAll} />}
                      {partyModalTab === "detail" ? (
                        partyDetail && partyForm.partyType ? (
                          <PartyDetailEditor
                            value={partyDetail}
                            onChange={updatePartyDetail}
                            partyType={partyForm.partyType}
                            hasSessions={partyForm.partyType === "solo" && partyForm.optionMode === "options"}
                            usingDefault={partyEditMode === "edit" && detailUsingDefault}
                            currentId={partyForm.id}
                            sources={[...PARTIES]
                              .sort((a, b) => Number(b.id) - Number(a.id))
                              .map<DetailSourceParty>(p => ({
                                id: p.id, title: p.title, dateString: p.dateString,
                                partyType: adminPartyRows[p.id]?.partyType ?? partyTypeOf(p),
                                detail: adminPartyRows[p.id]?.detail ?? null,
                              }))}
                          />
                        ) : (
                          <p className="text-sm font-bold text-gray-500 bg-gray-50 rounded-xl p-6 text-center">
                            [기본 정보] 탭에서 파티 종류를 먼저 선택해주세요.
                          </p>
                        )
                      ) : (
                      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-x-8 lg:items-start">
                        {/* lg 이상 2단 — 왼쪽: 파티 종류·대표이미지·상단이미지·쿠폰 옵션 / 오른쪽: 기본 정보·참가비·정원·자격·카테고리.
                             모바일·md 는 두 묶음을 풀어(contents) 예전 순서 그대로 한 줄로 보여준다(쿠폰 옵션은 order-last 로 맨 끝) */}
                        <div className="contents lg:flex lg:flex-col lg:gap-4">
                          <h4 className="text-[13px] md:text-sm font-black text-gray-500">파티 종류 · 이미지</h4>
                          {/* 파티 종류 */}
                          <div>
                            <label className="block text-sm font-bold text-gray-700 mb-1.5">파티 종류 *</label>
                            <div className="grid grid-cols-2 gap-3">
                              {PARTY_TYPES.map(t => (
                                <button key={t} type="button" onClick={() => selectPartyType(t)} aria-pressed={partyForm.partyType === t}
                                  className={`w-full py-4 rounded-xl border-2 text-base md:text-lg font-black transition-all ${partyForm.partyType === t ? "border-brand-black bg-brand-black text-white" : "border-gray-200 text-gray-500 hover:border-gray-300"} min-h-11 md:min-h-0`}>
                                  {PARTY_TYPE_ADMIN_LABELS[t]}
                                </button>
                              ))}
                            </div>
                            {partyForm.partyType === "solo" && (
                              <p className="text-[13px] md:text-sm font-bold text-gray-600 mt-2">‘파티’는 매칭 투표가 없습니다.</p>
                            )}
                          </div>

                          {/* 대표이미지 — 파티신청(메인페이지)·파티 목록 카드 (imageUrl) */}
                          <div>
                            <label className="block text-sm font-bold text-gray-700 mb-1.5">대표이미지</label>
                            <div className="flex items-start gap-3 lg:flex-col">
                              <div className="w-28 h-20 lg:w-full lg:h-auto lg:aspect-[7/5] bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center flex-shrink-0">
                                {partyForm.imageUrl
                                  ? <img src={partyForm.imageUrl} alt="" className="w-full h-full object-cover" />
                                  : <ImageIcon size={20} className="text-gray-500" />}
                              </div>
                              <div className="flex-1 min-w-0 lg:w-full">
                                <input type="file" accept="image/*" aria-label="대표이미지"
                                  onChange={e => { const f = e.target.files?.[0]; if (f) uploadImage(f, "imageUrl"); }}
                                  className="block w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-brand-black file:text-white file:font-bold file:cursor-pointer hover:file:bg-brand-point" />
                                <p className="text-[13px] md:text-sm text-gray-500 mt-1.5">파티신청(메인페이지)·파티 목록 카드에 노출되는 이미지. 가로형 권장 (예: 1200×300)</p>
                                <p className="text-[13px] md:text-sm text-gray-500">JPG/PNG/WebP, 최대 10MB</p>
                                {uploading === "imageUrl" && <p className="text-[13px] md:text-sm text-brand-point-ink mt-1">업로드 중...</p>}
                                {partyForm.imageUrl && (
                                  <button onClick={() => { setPartyForm(p => ({ ...p, imageUrl: "" })); setPartyFormDirty(true); }}
                                    className="text-xs text-red-500 mt-1.5 underline min-h-11 md:min-h-0">이미지 제거</button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* 상단이미지 — 상세페이지 맨 위 16:9 (heroImageUrl). 대표이미지 바로 아래. 파일을 고르면 16:9 자르기 창 → 1600×900 JPEG 업로드 */}
                          <div>
                            <label className="block text-sm font-bold text-gray-700 mb-1.5">상단이미지</label>
                            <div className="flex items-start gap-3 lg:flex-col">
                              <div className="w-36 lg:w-full aspect-video bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center flex-shrink-0" data-testid="hero-image-preview">
                                {partyForm.heroImageUrl
                                  ? <img src={partyForm.heroImageUrl} alt="" className="w-full h-full object-cover" />
                                  : <ImageIcon size={20} className="text-gray-500" />}
                              </div>
                              <div className="flex-1 min-w-0 lg:w-full">
                                <input ref={heroFileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="상단이미지 파일 선택"
                                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickHeroFile(f); }} />
                                <div className="flex flex-wrap items-center gap-2">
                                  {partyForm.heroImageUrl ? (
                                    <>
                                      <button type="button" disabled={uploading === "heroImageUrl"}
                                        onClick={() => { if (heroSourceFile) setHeroCropFile(heroSourceFile); else heroFileInputRef.current?.click(); }}
                                        className="min-h-11 md:min-h-0 px-3 py-2 rounded-lg bg-brand-black text-white text-xs font-bold hover:bg-brand-point hover:text-black disabled:opacity-40">수정</button>
                                      <button type="button" disabled={uploading === "heroImageUrl"}
                                        onClick={() => { setPartyForm(p => ({ ...p, heroImageUrl: "" })); setHeroSourceFile(null); setPartyFormDirty(true); }}
                                        className="min-h-11 md:min-h-0 px-1 text-xs text-red-500 underline disabled:opacity-40">이미지 제거</button>
                                    </>
                                  ) : (
                                    <button type="button" disabled={uploading === "heroImageUrl"} onClick={() => heroFileInputRef.current?.click()}
                                      className="min-h-11 md:min-h-0 px-3 py-2 rounded-lg bg-brand-black text-white text-xs font-bold hover:bg-brand-point hover:text-black disabled:opacity-40">등록</button>
                                  )}
                                </div>
                                <p className="text-[13px] md:text-sm text-gray-500 mt-1.5">상세페이지 맨 위에 16:9 비율로 노출. 1600×900 권장(최소 1280×720), JPG 권장. 왼쪽 위는 상태 배지, 오른쪽 아래는 인원 표시가 겹치니 비워 두고 중요한 장면은 가운데에. 미등록 시 대표이미지가 원본 비율로 표시돼요.</p>
                                {uploading === "heroImageUrl" && <p className="text-[13px] md:text-sm text-brand-point-ink mt-1">업로드 중...</p>}
                              </div>
                            </div>
                          </div>
                          {heroCropFile && (
                            <PartyHeroCropModal
                              file={heroCropFile}
                              onCancel={() => setHeroCropFile(null)}
                              onApply={applyHeroCrop}
                              onPickOther={() => heroFileInputRef.current?.click()}
                            />
                          )}

                          {/* 쿠폰 적용 불가 (매칭·솔로 공통) — 서버(결제 준비·무통장 신청·결제 완료)도 같은 값으로 쿠폰을 막는다 */}
                          <div className="pt-2 border-t border-gray-100 order-last lg:order-none">
                            <label className="flex items-start gap-3 w-full min-h-11 py-2 -my-1 px-2 -mx-2 rounded-lg hover:bg-gray-50 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={partyForm.couponDisabled}
                                onChange={e => setPartyForm(p => ({ ...p, couponDisabled: e.target.checked }))}
                                className="mt-0.5 w-5 h-5 md:w-4 md:h-4 accent-black flex-shrink-0"
                              />
                              <span>
                                <span className="block text-sm font-black text-gray-700">쿠폰 적용 불가</span>
                                <span className="block text-[13px] md:text-sm font-medium text-gray-500 mt-0.5">체크 시 이 파티 결제에 쿠폰을 사용할 수 없습니다</span>
                              </span>
                            </label>
                          </div>
                        </div>
                        <div className="contents lg:flex lg:flex-col lg:gap-4">
                          <div className="pt-4 border-t border-gray-100 lg:pt-0 lg:border-t-0"><h4 className="text-[13px] md:text-sm font-black text-gray-500">기본 정보</h4></div>
                          {/* 제목 */}
                          <FormField label="제목 *" value={partyForm.title} onChange={v => setPartyForm(p => ({ ...p, title: v }))} />
                          {/* 내용 */}
                          <FormField label="한 줄 소개 (제목 아래 표시)" value={partyForm.description} onChange={v => setPartyForm(p => ({ ...p, description: v }))} textarea />
                          {/* 일시 */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {partyForm.partyType === "solo" && partyForm.optionMode === "options" ? (
                              <FormField label="일시 (표시용 텍스트) *" value={partyForm.dateString} onChange={v => setPartyForm(p => ({ ...p, dateString: v }))}
                                placeholder="2026. 8. 1 (토) 19:00 — 시각은 24시간 형식" hint="시각은 첫 회차 시각으로 자동 저장됩니다" />
                            ) : (
                              <FormField label="일시 (표시용 텍스트) *" value={partyForm.dateString} onChange={v => setPartyForm(p => ({ ...p, dateString: v }))} placeholder="2026. 8. 1 (토) 19:00" />
                            )}
                            <div className="lg:order-first">
                              <label className="block text-sm font-bold text-gray-700 mb-1.5">달력 날짜 *</label>
                              <input type="date" value={partyForm.calendarDate} onChange={e => setPartyForm(p => ({ ...p, calendarDate: e.target.value }))}
                                className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0" aria-label="달력 날짜" />
                            </div>
                          </div>
                          {/* 장소/대상 — lg 이상 2열 */}
                          <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4">
                            <div className="space-y-4">
                              <FormField label="장소 *" value={partyForm.location} onChange={v => setPartyForm(p => ({ ...p, location: v }))} />
                              {/* 짧은 장소명 — 상세페이지 하단 바 (지역 필터용 locationTag 와 따로) */}
                              <div>
                                <label htmlFor="party-location-short" className="block text-sm font-bold text-gray-700 mb-1.5">짧은 장소명 (예: 분당, 수원)</label>
                                <input id="party-location-short" type="text" value={partyForm.locationShort} maxLength={10}
                                  onChange={e => setPartyForm(p => ({ ...p, locationShort: e.target.value }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0" />
                                <p className="mt-1.5 text-[13px] md:text-sm text-gray-500">상세페이지 하단 바에 표시돼요. 비우면 지역 태그가 표시돼요.</p>
                              </div>
                            </div>
                            <FormField label="대상 *" value={partyForm.target} onChange={v => setPartyForm(p => ({ ...p, target: v }))} placeholder="만 25-35세 / 남녀비율 1:1" />
                          </div>
                          <div className="pt-4 border-t border-gray-100"><h4 className="text-[13px] md:text-sm font-black text-gray-500">참가비 · 정원</h4></div>
                          {/* 솔로파티 — 참가 구성 사용 / 단일 가격 (명세 7-1) */}
                          {partyForm.partyType === "solo" && (
                            <div>
                              <label className="block text-sm font-bold text-gray-700 mb-1.5">참가비·정원 방식 *</label>
                              <div className="grid grid-cols-2 gap-3" role="group" aria-label="참가비·정원 방식">
                                {([["options", "참가 구성 사용"], ["single", "단일 가격"]] as const).map(([m, label]) => (
                                  <button key={m} type="button" onClick={() => selectOptionMode(m)} aria-pressed={partyForm.optionMode === m}
                                    className={`w-full py-3 rounded-xl border-2 text-sm md:text-base font-black transition-all ${partyForm.optionMode === m ? "border-brand-black bg-brand-black text-white" : "border-gray-200 text-gray-500 hover:border-gray-300"} min-h-11 md:min-h-0`}>
                                    {label}
                                  </button>
                                ))}
                              </div>
                              <p className="text-[13px] md:text-sm text-gray-500 mt-2">참가 구성: 1부·2부 같은 회차와 1부만·2부만·1부+2부 같은 참가 항목을 정합니다. 단일 가격: 남/여 참가비와 정원 하나씩.</p>
                            </div>
                          )}
                          {partyForm.partyType === "solo" && partyForm.optionMode === "options" ? (
                            <PartyOptionsEditor
                              value={partyForm.optionsDraft}
                              onChange={next => { setPartyForm(p => ({ ...p, optionsDraft: next })); setPartyFormDirty(true); }}
                              applicants={partyForm.id ? adminPartyRows[partyForm.id]?.applicants ?? null : null}
                            />
                          ) : (<>
                          {/* 남·여 참가비 + 남·여 정원 — lg 이상 윗줄 4칸, 아랫줄 [할인율 | 미리보기(2칸) | 정원 안내].
                               lg 미만: 참가비 → 할인율 → 미리보기 → 정원 (docs/specs/party-discount-rate.md 9장) */}
                          <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-4 lg:gap-4">
                            {/* 참가비 — 성별별 분리 입력 */}
                            <div className="grid grid-cols-2 gap-4 lg:col-span-2 lg:col-start-1 lg:row-start-1">
                              <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1.5">남성 참가비 (원) *</label>
                                <input
                                  type="number" min={0} step={1000} inputMode="numeric"
                                  value={partyForm.priceMale}
                                  onChange={e => {
                                    const v = Math.max(0, parseInt(e.target.value || "0", 10));
                                    // price 폴백 동기화 (남/여 평균 또는 남성가). priceForGender 폴백용.
                                    setPartyForm(p => ({ ...p, priceMale: v, price: v || p.priceFemale || p.price }));
                                  }}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
                                  aria-label="남성 참가비"
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1.5">여성 참가비 (원) *</label>
                                <input
                                  type="number" min={0} step={1000} inputMode="numeric"
                                  value={partyForm.priceFemale}
                                  onChange={e => {
                                    const v = Math.max(0, parseInt(e.target.value || "0", 10));
                                    setPartyForm(p => ({ ...p, priceFemale: v, price: p.priceMale || v || p.price }));
                                  }}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
                                  aria-label="여성 참가비"
                                />
                              </div>
                            </div>
                            {/* 할인율 — 0 또는 비우면 할인 없음. 결제 금액도 할인가 (서버 api/lib.php priceForGender) */}
                            <div className="lg:col-start-1 lg:row-start-2">
                              <label htmlFor="party-discount-rate" className="block text-sm font-bold text-gray-700 mb-1.5">할인율 (%)</label>
                              <div className="relative w-[140px] lg:w-full">
                                <input
                                  id="party-discount-rate"
                                  type="number" min={0} max={90} step={1} inputMode="numeric" placeholder="0"
                                  value={partyForm.discountRate}
                                  onChange={e => {
                                    // 숫자만, 최대 90 — 소수·음수는 입력되지 않는다
                                    const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
                                    setPartyForm(p => ({ ...p, discountRate: raw === "" ? "" : String(Math.min(90, parseInt(raw, 10))) }));
                                  }}
                                  className={`w-full pl-4 pr-9 py-3 rounded-lg border text-base md:text-sm font-medium bg-white focus:ring-2 outline-none min-h-11 md:min-h-0 ${
                                    formDiscountRate(partyForm.discountRate) > 0 ? "border-discount focus:ring-discount/25" : "border-gray-200 focus:ring-brand-point"}`}
                                />
                                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-gray-500" aria-hidden>%</span>
                              </div>
                              <p className="mt-1.5 text-[13px] md:text-sm text-gray-500">0 또는 비우면 할인 없음 · 1~90 정수</p>
                            </div>
                            {/* 할인 미리보기 — 상세페이지와 같은 정가 화살표 + 할인가 + 배지 (입력하면 바로 갱신) */}
                            {formDiscountRate(partyForm.discountRate) > 0 && (() => {
                              const rate = formDiscountRate(partyForm.discountRate);
                              return (
                                <div className="lg:col-span-2 lg:col-start-2 lg:row-start-2" data-testid="discount-preview">
                                  <p className="text-sm font-bold text-gray-700 mb-1.5">상세페이지 표시</p>
                                  <div className="flex flex-col gap-1.5 rounded-[10px] border border-discount-line bg-discount-bg px-3 py-2.5">
                                    {([["남성", "text-male"], ["여성", "text-female"]] as const).map(([g, cls]) => {
                                      const base = basePriceForGender(partyForm, g);
                                      return (
                                        <div key={g} className="flex flex-wrap items-center gap-1.5">
                                          <span className={`w-7 flex-shrink-0 text-[12px] font-bold ${cls}`}>{g}</span>
                                          <DiscountArrow price={base} />
                                          <span className="whitespace-nowrap text-[16px] font-black tabular-nums text-discount">₩{discountedPrice(base, rate).toLocaleString()}</span>
                                          <DiscountBadge rate={rate} />
                                        </div>
                                      );
                                    })}
                                  </div>
                                  <p className="mt-1.5 text-[13px] md:text-sm text-gray-500">백원 단위 내림. 결제도 이 금액으로 진행됩니다.</p>
                                </div>
                              );
                            })()}
                            {/* 정원 */}
                            <div className="grid grid-cols-2 gap-4 lg:col-span-2 lg:col-start-3 lg:row-start-1">
                              <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1.5">남성 정원 *</label>
                                <input type="number" min={0} max={100} value={partyForm.maleStock} onChange={e => {
                                    const cleaned = String(parseInt(e.target.value || "0", 10));
                                    e.target.value = cleaned; // 선행 0 제거 즉시 반영 (controlled input 미갱신 방지)
                                    setPartyForm(p => ({ ...p, maleStock: parseInt(cleaned, 10) }));
                                  }}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0" aria-label="남성 정원" />
                              </div>
                              <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1.5">여성 정원 *</label>
                                <input type="number" min={0} max={100} value={partyForm.femaleStock} onChange={e => {
                                    const cleaned = String(parseInt(e.target.value || "0", 10));
                                    e.target.value = cleaned;
                                    setPartyForm(p => ({ ...p, femaleStock: parseInt(cleaned, 10) }));
                                  }}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0" aria-label="여성 정원" />
                              </div>
                              <p className="col-span-2 -mt-2 text-[13px] md:text-sm text-gray-500 lg:hidden">입력한 정원이 결제 마감 기준이 됩니다.</p>
                            </div>
                            <p className="hidden lg:block lg:col-start-4 lg:row-start-2 text-sm text-gray-500">입력한 정원이 결제 마감 기준이 됩니다.</p>
                          </div>
                          </>)}

                          {/* 참가 자격 제한 — 신규 섹션 */}
                          <div className="pt-2 border-t border-gray-100">
                            <p className="text-sm font-black text-gray-700 mb-3">참가 자격 제한 <span className="text-gray-500 font-medium">· 비워두면 무제한</span></p>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
                              <div>
                                <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">최소 나이 (만)</label>
                                <input
                                  type="number" min={0} max={120} placeholder="예: 25"
                                  value={partyForm.minAge}
                                  onChange={e => setPartyForm(p => ({ ...p, minAge: e.target.value.replace(/\D/g, "") }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none tabular-nums min-h-11 md:min-h-0"
                                  aria-label="최소 나이"
                                />
                              </div>
                              <div>
                                <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">최대 나이 (만)</label>
                                <input
                                  type="number" min={0} max={120} placeholder="예: 35"
                                  value={partyForm.maxAge}
                                  onChange={e => setPartyForm(p => ({ ...p, maxAge: e.target.value.replace(/\D/g, "") }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none tabular-nums min-h-11 md:min-h-0"
                                  aria-label="최대 나이"
                                />
                              </div>
                              <div className="col-span-2 md:col-span-1">
                                <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">혼인여부</label>
                                <select
                                  value={partyForm.allowedMaritalStatus}
                                  onChange={e => setPartyForm(p => ({ ...p, allowedMaritalStatus: e.target.value as "all" | "싱글" | "돌싱" }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
                                  aria-label="혼인여부 제한"
                                >
                                  {/* 순서·문구만 바꿈, 저장값(싱글/돌싱/all)은 그대로 (docs/specs/party-request-tabs.md) */}
                                  <option value="싱글">싱글 전용 (돌싱 차단)</option>
                                  <option value="돌싱">돌싱 (싱글도 허용)</option>
                                  <option value="all">누구나 (모두 허용)</option>
                                </select>
                              </div>
                            </div>
                            {partyForm.minAge && partyForm.maxAge && parseInt(partyForm.minAge, 10) > parseInt(partyForm.maxAge, 10) && (
                              <p className="text-[13px] md:text-sm text-red-500 font-medium mt-2 ml-1">최소 나이가 최대 나이보다 큽니다.</p>
                            )}
                          </div>

                          {/* 메인 페이지 카테고리 — 3 셀렉트 */}
                          <div className="pt-4 border-t border-gray-100"><h4 className="text-[13px] md:text-sm font-black text-gray-500">옵션</h4></div>
                          <div>
                            <p className="text-sm font-black text-gray-700 mb-3">
                              메인 페이지 카테고리 <span className="text-gray-500 font-medium">· 메인 화면 파티 일정에 태그로 표시 (미지정·누구나는 표시 안 함)</span>
                            </p>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
                              <div>
                                <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">대상별</label>
                                <select
                                  value={partyForm.targetGroup}
                                  onChange={e => setPartyForm(p => ({ ...p, targetGroup: e.target.value as PartyForm["targetGroup"] }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
                                  aria-label="대상별 카테고리"
                                >
                                  {/* "누구나" = 미지정(빈 값) — 저장값은 그대로 */}
                                  <option value="">누구나</option>
                                  <option value="싱글">싱글</option>
                                  <option value="돌싱">돌싱</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">테마별</label>
                                <select
                                  value={partyForm.theme}
                                  onChange={e => setPartyForm(p => ({ ...p, theme: e.target.value as PartyForm["theme"] }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
                                  aria-label="테마별 카테고리"
                                >
                                  <option value="">미지정</option>
                                  {THEMES.map(t => <option key={t} value={t}>{t}</option>)}
                                  {/* 예전 값(티타임·사케파티·쿠킹클래스)은 그 값이 저장된 파티를 열었을 때만 — 그대로 저장하면 유지된다 */}
                                  {(LEGACY_THEMES as readonly string[]).includes(partyForm.theme) && (
                                    <option value={partyForm.theme}>{categoryLabel(partyForm.theme)} (이전 분류)</option>
                                  )}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">지역별</label>
                                <select
                                  value={partyForm.locationTag}
                                  onChange={e => setPartyForm(p => ({ ...p, locationTag: e.target.value as PartyForm["locationTag"] }))}
                                  className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
                                  aria-label="지역별 카테고리"
                                >
                                  <option value="">미지정</option>
                                  <option value="서울">서울</option>
                                  <option value="성남">성남</option>
                                  <option value="수원">수원</option>
                                  <option value="용인">용인</option>
                                  <option value="인천">인천</option>
                                  {/* '기타' 옵션 노출 제외 — 신규 등록/수정 시 선택 차단.
                                      기존 '기타' 파티 데이터는 DB 에 그대로 보존되며,
                                      관리자가 해당 파티를 열면 select 값이 빈 상태로 표시됨 → 재선택 유도.
                                      표시 순서: 메인 페이지와 동일하게 인천/용인 위치 교체 (값 무변경). */}
                                </select>
                              </div>
                            </div>
                          </div>

                        </div>
                      </div>
                      )}
                      {/* 수정 화면 하단 — [파티 취소] (기존 [삭제]와 떨어진 곳, 명세 6-1). 취소된 파티는 남은 환불·무통장 송금 목록 */}
                      {partyEditMode === "edit" && editingParty && partyModalTab === "basic" && (
                        <div className="pt-6 mt-2 border-t border-dashed border-gray-200">
                          <PartyCancelPanel party={editingParty} onChanged={loadAll} />
                        </div>
                      )}
                    </div>
                    {/* 고정 푸터 */}
                    <div className="bg-white border-t border-gray-200 px-4 md:px-7 py-3 md:py-4 grid grid-cols-3 gap-2 md:flex md:justify-end md:items-center flex-shrink-0">
                      {partyFormDirty && <span className="hidden md:block md:mr-auto text-xs font-medium text-gray-500">저장하지 않은 변경 있음</span>}
                      <button onClick={closePartyForm} className="min-h-12 md:min-h-0 px-4 py-2.5 rounded-lg text-base md:text-sm font-bold border border-gray-200 hover:bg-gray-50">취소</button>
                      <button onClick={savePartyForm} className="col-span-2 min-h-12 md:min-h-0 px-5 py-2.5 rounded-lg text-base md:text-sm font-black bg-brand-black text-white hover:bg-brand-point hover:text-black transition-all">
                        {partyEditMode === "create" ? "등록" : "수정 저장"}
                      </button>
                    </div>
                  </div>
                  {/* 종류를 바꿀 때 — 상세페이지 안내를 새 종류의 기본 내용으로 바꿀지 확인 */}
                  {typeSwitchPrompt && (
                    <div className="fixed inset-0 z-[210] bg-black/40 flex items-center justify-center p-0 md:p-4" role="dialog" aria-modal="true">
                      <div className="bg-white rounded-none md:rounded-2xl shadow-2xl w-full h-[100dvh] md:h-auto max-w-none md:max-w-sm p-5 md:p-6 flex flex-col justify-center">
                        <p className="font-black text-base md:text-lg text-brand-black break-keep">
                          상세페이지 안내를 {PARTY_TYPE_ADMIN_LABELS[typeSwitchPrompt]} 기본 내용으로 바꿀까요?
                        </p>
                        <div className="grid grid-cols-2 gap-2 md:flex md:justify-end mt-5">
                          <button type="button" onClick={() => setTypeSwitchPrompt(null)}
                            className="px-4 py-2.5 rounded-lg text-sm font-bold border border-gray-200 hover:bg-gray-50 min-h-11 md:min-h-0">지금 내용 유지</button>
                          <button type="button" onClick={() => {
                              setPartyDetail(templateFor(typeSwitchPrompt, typeSwitchPrompt === "solo" && (partyEditMode === "create" || partyForm.optionMode === "options"))); setDetailTouched(false);
                              setPartyFormDirty(true); setTypeSwitchPrompt(null);
                            }}
                            className="px-4 py-2.5 rounded-lg text-sm font-black bg-brand-black text-white hover:bg-brand-point hover:text-black min-h-11 md:min-h-0">바꾸기</button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </section>
            );
          })()}

          {/* === 쿠폰 관리 (범용 코드 방식) === */}
          {tab === "coupons" && (
            <section>
              <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                <div>
                  <h2 className="text-xl md:text-2xl font-black">쿠폰 관리</h2>
                  <p className="text-sm text-gray-500 font-medium mt-1">모든 결제에 사용 가능한 범용 쿠폰 — 정액(원) / 정률(%) · 발급 수량 한도</p>
                </div>
                <div className="grid grid-cols-2 gap-2 w-full md:w-auto md:flex">
                  <button onClick={addCoupon} className="inline-flex items-center justify-center gap-1.5 bg-brand-point text-brand-black px-4 py-2.5 rounded-lg text-sm font-black hover:brightness-95 transition-all min-h-11 md:min-h-0 md:h-10">
                    <Plus size={14} /> 쿠폰 추가
                  </button>
                  <button onClick={saveCoupons} className="bg-brand-black text-white px-4 py-2.5 rounded-lg text-sm font-black hover:bg-brand-point hover:text-black transition-all min-h-11 md:min-h-0 md:h-10">
                    저장
                  </button>
                </div>
              </div>
              {/* 모바일: 같은 표의 행을 카드처럼 쌓아 보여준다(행·입력·핸들러는 하나 — 인라인 편집 로직 중복 없음) */}
              <div className="md:bg-white md:rounded-2xl md:border md:border-gray-200 md:overflow-auto md:max-h-[calc(100vh-220px)]">
                <table className="block md:table w-full text-sm md:whitespace-nowrap">
                  <thead className="hidden md:table-header-group bg-gray-50 text-gray-600 font-bold md:sticky md:top-0 md:z-10">
                    <tr>
                      <th className="text-left px-3 md:px-4 py-3">쿠폰 코드</th>
                      <th className="text-left px-3 md:px-4 py-3">종류</th>
                      <th className="text-right px-3 md:px-4 py-3">할인값</th>
                      <th className="text-left px-3 md:px-4 py-3">할인 대상</th>
                      <th className="text-right px-3 md:px-4 py-3">총 수량</th>
                      <th className="text-left px-3 md:px-4 py-3">만료일</th>
                      <th className="text-left px-3 md:px-4 py-3">상태</th>
                      <th className="text-left px-3 md:px-4 py-3">관리</th>
                    </tr>
                  </thead>
                  <tbody className="block md:table-row-group space-y-3 md:space-y-0">
                    {coupons.length === 0 && (
                      <tr className="block md:table-row bg-white rounded-2xl border border-gray-200 md:border-0 md:rounded-none"><td colSpan={8} className="block md:table-cell text-center text-sm text-gray-500 py-8 px-4">등록된 쿠폰이 없습니다. [쿠폰 추가] 버튼으로 등록하세요.</td></tr>
                    )}
                    {coupons.map((c, idx) => {
                      const isPercent = c.discount_type === "percent";
                      const used      = c.used_count ?? 0;
                      const remain    = c.max_count > 0 ? Math.max(0, c.max_count - used) : null;
                      return (
                        <tr key={idx} className="block md:table-row bg-white rounded-2xl border border-gray-200 p-4 md:p-0 md:rounded-none md:border-0 md:border-t md:border-gray-100 md:even:bg-gray-50/50 md:hover:bg-brand-point/5">
                          <td className="block md:table-cell pb-2 md:px-4 md:py-3">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0 block mb-1">쿠폰 코드</span>
                            <input
                              type="text" value={c.code}
                              onChange={e => updateCoupon(idx, { code: e.target.value.toUpperCase() })}
                              placeholder="WELCOME2026"
                              className="w-full md:w-36 px-2.5 py-1.5 rounded-lg border border-gray-200 text-base md:text-sm font-black uppercase bg-white min-h-11 md:min-h-0"
                            />
                          </td>
                          <td className="flex items-center justify-between gap-3 py-1.5 md:table-cell md:px-4 md:py-3">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0">종류</span>
                            <select
                              value={c.discount_type}
                              onChange={e => updateCoupon(idx, { discount_type: e.target.value as "amount" | "percent" })}
                              className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-base md:text-sm font-bold bg-white min-h-11 md:min-h-0"
                              aria-label="할인 종류"
                            >
                              <option value="amount">정액 (원)</option>
                              <option value="percent">정률 (%)</option>
                            </select>
                          </td>
                          <td className="flex items-center justify-between gap-3 py-1.5 md:table-cell md:px-4 md:py-3 md:text-right md:tabular-nums">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0">할인값</span>
                            <span className="inline-flex items-center">
                            <input
                              type="number" min={0} max={isPercent ? 100 : undefined}
                              step={isPercent ? 1 : 1000}
                              value={c.amount}
                              onChange={e => {
                                let v = Math.max(0, parseInt(e.target.value || "0", 10));
                                if (isPercent) v = Math.min(100, v);
                                e.target.value = String(v); // 선행 0 제거 즉시 반영 (controlled input 미갱신 방지)
                                updateCoupon(idx, { amount: v });
                              }}
                              className="w-24 px-2.5 py-1.5 rounded-lg border border-gray-200 text-base md:text-sm font-bold bg-white text-right md:tabular-nums min-h-11 md:min-h-0" aria-label="할인값"
                            />
                            <span className="ml-1 text-gray-500 text-xs">{isPercent ? "%" : "원"}</span>
                            </span>
                          </td>
                          <td className="flex items-center justify-between gap-3 py-1.5 md:table-cell md:px-4 md:py-3">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0">할인 대상</span>
                            <div className="flex items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 min-h-11 md:min-h-0 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={c.maleAllowed}
                                  onChange={e => {
                                    const next = e.target.checked;
                                    if (!next && !c.femaleAllowed) return; // 남/여 최소 1개는 체크 유지
                                    updateCoupon(idx, { maleAllowed: next });
                                  }}
                                  className="w-4 h-4 accent-info cursor-pointer"
                                  aria-label="남성 할인 대상"
                                />
                                <span className="text-xs font-black text-info">남성</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 min-h-11 md:min-h-0 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={c.femaleAllowed}
                                  onChange={e => {
                                    const next = e.target.checked;
                                    if (!next && !c.maleAllowed) return; // 남/여 최소 1개는 체크 유지
                                    updateCoupon(idx, { femaleAllowed: next });
                                  }}
                                  className="w-4 h-4 accent-rose-500 cursor-pointer"
                                  aria-label="여성 할인 대상"
                                />
                                <span className="text-xs font-black text-rose-600">여성</span>
                              </label>
                            </div>
                          </td>
                          <td className="flex items-center justify-between gap-3 py-1.5 md:table-cell md:px-4 md:py-3 md:text-right md:tabular-nums">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0">총 수량</span>
                            <span className="block text-right">
                            <input
                              type="number" min={0} step={1}
                              value={c.max_count}
                              onChange={e => {
                                const v = Math.max(0, parseInt(e.target.value || "0", 10));
                                e.target.value = String(v); // 선행 0 제거 즉시 반영 (controlled input 미갱신 방지)
                                updateCoupon(idx, { max_count: v });
                              }}
                              className="w-20 px-2.5 py-1.5 rounded-lg border border-gray-200 text-base md:text-sm font-bold bg-white text-right md:tabular-nums min-h-11 md:min-h-0"
                              aria-label="총 수량" placeholder="0=무제한"
                            />
                            <div className="text-xs text-gray-500 mt-0.5 text-right">
                              사용 {used}건{remain !== null ? ` / 잔여 ${remain}건` : ""}
                            </div>
                            </span>
                          </td>
                          <td className="flex items-center justify-between gap-3 py-1.5 md:table-cell md:px-4 md:py-3">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0">만료일</span>
                            <input
                              type="date" value={c.expiresAt}
                              onChange={e => updateCoupon(idx, { expiresAt: e.target.value })}
                              className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white min-h-11 md:min-h-0" aria-label="만료일"
                            />
                          </td>
                          <td className="flex items-center justify-between gap-3 py-1.5 md:table-cell md:px-4 md:py-3">
                            <span className="md:hidden text-[13px] font-bold text-gray-500 flex-shrink-0">상태</span>
                            <label className="inline-flex items-center gap-2 min-h-11 md:min-h-0 cursor-pointer">
                              <input
                                type="checkbox" checked={c.active}
                                onChange={e => updateCoupon(idx, { active: e.target.checked })}
                                className="w-4 h-4 accent-brand-point cursor-pointer"
                              />
                              <span className={`text-xs font-black ${c.active ? "text-emerald-600" : "text-gray-500"}`}>
                                {c.active ? "활성" : "비활성"}
                              </span>
                            </label>
                          </td>
                          <td className="block md:table-cell pt-2 md:px-4 md:py-3">
                            <button type="button" onClick={() => removeCoupon(idx)} className="w-full md:w-auto bg-red-50 md:bg-white md:border md:border-danger text-danger px-3 py-1.5 rounded-lg text-sm md:text-xs font-bold hover:bg-danger hover:text-white transition-all min-h-11 md:min-h-0">
                              <Trash2 size={11} className="inline mr-1" />삭제
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[13px] md:text-sm text-gray-500 mt-3 leading-relaxed">
                · <strong>종류</strong> — 정액(원): 정해진 금액 차감 / 정률(%): 결제 금액의 N% 차감.<br />
                · <strong>할인 대상</strong> — 체크된 성별만 이 쿠폰을 사용할 수 있음. 남/여 둘 다 체크 시 모두 사용 가능(기본값). 최소 1개는 항상 체크되어 있어야 함.<br />
                · <strong>총 수량</strong> — 전체 사용자 누적 발급 가능 수량. 0 = 무제한. 한도 도달 시 자동 차단.<br />
                · 한 사용자가 동일 쿠폰을 두 번 이상 사용할 수 없음.<br />
                · 만료일 비어있으면 무기한. 변경 후 [저장] 버튼 클릭 필요.
              </p>
            </section>
          )}

          {/* === 기업 정보 === */}
          {tab === "company" && (
            <section className="max-w-2xl lg:max-w-4xl">
              <div className="flex items-end justify-between mb-4 md:mb-5">
                <div>
                  <h2 className="text-xl md:text-2xl font-black">기업 정보</h2>
                  <p className="text-sm text-gray-500 font-medium mt-1">푸터에 노출되는 정보</p>
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-gray-200 p-5 md:p-6 space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-x-5 lg:gap-y-4">
                {([
                  ["name", "상호명"],
                  ["ceo", "대표자명"],
                  ["biz_no", "사업자등록번호"],
                  ["address", "주소"],
                  ["telecom", "통신판매업신고"],
                ] as const).map(([key, label]) => (
                  <div key={key} className={key === "address" ? "lg:col-span-2" : undefined}>
                    <label className="block text-sm font-bold text-gray-700 mb-1.5">{label}</label>
                    <input
                      type="text" value={company[key] ?? ""}
                      onChange={e => setCompany(prev => ({ ...prev, [key]: e.target.value }))}
                      className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point focus:border-brand-point outline-none min-h-11 md:min-h-0" aria-label={label}
                    />
                  </div>
                ))}
                <button onClick={saveCompany} className="w-full md:w-auto lg:col-span-2 lg:justify-self-start bg-brand-black text-white px-5 py-3 rounded-lg text-sm font-black hover:bg-brand-point hover:text-black transition-all mt-2 min-h-11 md:min-h-0">
                  저장
                </button>
                <p className="text-[13px] md:text-sm text-gray-500 leading-relaxed pt-2 lg:col-span-2">변경 사항은 푸터에 자동 반영됩니다 (페이지 새로고침 후).</p>
              </div>
            </section>
          )}

          {/* === 메인이미지 (히어로 롤링 슬라이드) — 탭을 열 때 /api/admin/hero.php 로드 === */}
          {tab === "hero" && <HeroEditor />}

          {/* === 후기 갤러리 관리 === */}
          {tab === "gallery" && (
            <section>
              <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                <div>
                  <h2 className="text-xl md:text-2xl font-black tracking-tight">현장스케치 관리</h2>
                  <p className="text-[13px] md:text-sm text-gray-500 mt-1">
                    메인페이지 현장스케치 섹션에 노출되는 이미지를 관리합니다. 변경 사항은 즉시 메인에 반영됩니다.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 bg-brand-point hover:brightness-110 text-black px-4 py-2.5 rounded-xl font-bold text-sm cursor-pointer transition-all md:h-10">
                  <Plus size={16} />
                  {galleryUploading ? "업로드 중..." : "이미지 추가"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={galleryUploading}
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) uploadGalleryImage(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              {gallery.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center">
                  <ImageIcon size={32} className="text-gray-500 mx-auto mb-3" />
                  <p className="text-sm text-gray-500">등록된 갤러리 이미지가 없습니다. 우측 상단 [이미지 추가] 버튼으로 업로드하세요.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5">
                  {gallery.map((g, idx) => (
                    <div key={g.id} className="bg-white rounded-2xl border border-gray-200 overflow-hidden group">
                      <div className="relative aspect-square bg-gray-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={g.image_path}
                          alt={g.alt_text || `갤러리 #${g.id}`}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="absolute top-2 left-2 bg-black/60 text-white text-xs font-black px-2 py-0.5 rounded-full">
                          {idx + 1} / {gallery.length}
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteGalleryItem(g.id, g.alt_text)}
                          className="absolute top-2 right-2 w-7 h-7 md:w-9 md:h-9 bg-red-500/90 hover:bg-red-600 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                          aria-label="삭제"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <div className="p-2.5 space-y-2">
                        <input
                          type="text"
                          value={g.alt_text}
                          placeholder="alt 설명 (검색·접근성)"
                          maxLength={200}
                          onChange={e => setGallery(prev => prev.map(x => x.id === g.id ? { ...x, alt_text: e.target.value } : x))}
                          onBlur={e => updateGalleryAlt(g.id, e.target.value)}
                          className="w-full px-2 py-1.5 text-base md:text-xs border border-gray-200 rounded-md focus:border-brand-point focus:outline-none min-h-11 md:min-h-0"
                        />
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => moveGalleryItem(g.id, -1)}
                            disabled={idx === 0}
                            className="flex-1 px-2 py-1.5 text-xs font-bold bg-gray-100 hover:bg-gray-200 disabled:bg-gray-50 disabled:text-gray-300 rounded-md transition-colors min-h-11 md:min-h-9"
                            title="앞으로 이동"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => moveGalleryItem(g.id, 1)}
                            disabled={idx === gallery.length - 1}
                            className="flex-1 px-2 py-1.5 text-xs font-bold bg-gray-100 hover:bg-gray-200 disabled:bg-gray-50 disabled:text-gray-300 rounded-md transition-colors min-h-11 md:min-h-9"
                            title="뒤로 이동"
                          >
                            ↓
                          </button>
                        </div>
                        <p className="text-[13px] md:text-sm text-gray-500 truncate" title={g.image_path}>
                          {g.image_path.replace(/^.*\//, "")}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* === 후기게시판 관리 === */}
          {tab === "reviews" && (
            <section>
              <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                <div>
                  <h2 className="text-xl md:text-2xl font-black tracking-tight">후기게시판</h2>
                  <p className="text-[13px] md:text-sm text-gray-500 mt-1">
                    회원 작성 후기 및 관리자 직접 등록 후기를 관리합니다. 사용자 화면에는 익명으로만 노출됩니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openReviewCreate}
                  className="inline-flex items-center gap-1.5 bg-brand-point text-brand-black px-4 py-2.5 rounded-lg text-sm font-black hover:brightness-95 transition-all min-h-11 md:min-h-0 md:h-10"
                >
                  <Plus size={14} /> 새 후기 등록
                </button>
              </div>

              <div className="hidden md:block bg-white rounded-2xl border border-gray-200 overflow-auto max-h-[calc(100vh-220px)]">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead className="bg-gray-50 text-gray-600 font-bold sticky top-0 z-10">
                    <tr>
                      <th className="text-left px-3 md:px-4 py-3">No</th>
                      <th className="text-left px-3 md:px-4 py-3">작성자 회원정보</th>
                      <th className="text-left px-3 md:px-4 py-3">성별</th>
                      <th className="text-left px-3 md:px-4 py-3">나이대</th>
                      <th className="text-left px-3 md:px-4 py-3">별점</th>
                      <th className="text-left px-3 md:px-4 py-3">후기 내용</th>
                      <th className="text-left px-3 md:px-4 py-3">작성일</th>
                      <th className="text-left px-3 md:px-4 py-3">관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviewsLoading && (
                      <tr><td colSpan={8} className="text-center text-gray-500 py-8">불러오는 중...</td></tr>
                    )}
                    {!reviewsLoading && reviews.length === 0 && (
                      <tr><td colSpan={8} className="text-center text-gray-500 py-8">등록된 후기가 없습니다. [새 후기 등록] 버튼으로 등록하세요.</td></tr>
                    )}
                    {reviews.map((r, idx) => (
                      <tr key={r.id} className="border-t border-gray-100 even:bg-gray-50/50 hover:bg-brand-point/5">
                        <td className="px-3 md:px-4 py-3 text-gray-500 tabular-nums">{idx + 1}</td>
                        <td className="px-3 md:px-4 py-3">
                          {r.is_admin_created ? (
                            <span className="text-xs font-bold text-gray-500">관리자 직접 등록</span>
                          ) : (
                            <div className="text-xs leading-relaxed">
                              <p className="font-bold text-brand-black">{r.author_name || "-"}</p>
                              <p className="text-gray-500 font-mono max-w-[200px] truncate" title={r.author_email || undefined}>{r.author_email || "-"}</p>
                              <p className="text-gray-500">{formatPhoneKR(r.author_phone || "")}</p>
                            </div>
                          )}
                        </td>
                        <td className="px-3 md:px-4 py-3 font-bold">{r.gender}</td>
                        <td className="px-3 md:px-4 py-3">{r.age_group}</td>
                        <td className="px-3 md:px-4 py-3">
                          <span className="inline-flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map(i => (
                              <Star key={i} size={13} className={i <= r.rating ? "fill-brand-point text-brand-point-ink" : "text-gray-200"} />
                            ))}
                          </span>
                        </td>
                        <td className="px-3 md:px-4 py-3 max-w-[280px] truncate text-gray-600" title={r.content}>{r.content}</td>
                        <td className="px-3 md:px-4 py-3 text-gray-500">{r.created_at?.slice(0, 10)}</td>
                        <td className="px-3 md:px-4 py-3">
                          <div className="flex gap-2">
                            <button type="button" onClick={() => openReviewEdit(r)}
                              className="p-1.5 rounded-lg bg-brand-black text-white hover:bg-brand-point hover:text-black transition-colors min-h-11 md:min-h-0" aria-label="수정">
                              <Pencil size={14} />
                            </button>
                            <button type="button" onClick={() => deleteReview(r.id)}
                              className="p-1.5 rounded-lg bg-white border border-danger text-danger hover:bg-danger hover:text-white transition-colors min-h-11 md:min-h-0" aria-label="삭제">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* 모바일 카드 — 같은 reviews 배열·같은 수정/삭제 핸들러 */}
              <div className="md:hidden space-y-3">
                {reviewsLoading && <p className="bg-white rounded-2xl border border-gray-200 text-center text-sm text-gray-500 py-8">불러오는 중...</p>}
                {!reviewsLoading && reviews.length === 0 && (
                  <p className="bg-white rounded-2xl border border-gray-200 text-center text-sm text-gray-500 py-8 px-4 break-keep">등록된 후기가 없습니다. [새 후기 등록] 버튼으로 등록하세요.</p>
                )}
                {reviews.map((r, idx) => (
                  <div key={r.id} className="bg-white rounded-2xl border border-gray-200 p-4">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-0.5 mr-1">
                        {[1, 2, 3, 4, 5].map(i => (
                          <Star key={i} size={16} className={i <= r.rating ? "fill-brand-point text-brand-point-ink" : "text-gray-300"} />
                        ))}
                      </span>
                      <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-gray-100 text-gray-700">{r.gender}</span>
                      <span className="inline-block px-2 py-0.5 rounded-full text-xs font-black bg-gray-100 text-gray-700">{r.age_group}</span>
                      <span className="ml-auto text-xs text-gray-500 tabular-nums">No.{idx + 1}</span>
                    </div>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-gray-800 whitespace-pre-wrap break-words line-clamp-4">{r.content}</p>
                    <dl className="mt-3 grid grid-cols-[56px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[13px]">
                      <dt className="text-gray-500">작성자</dt>
                      <dd className="min-w-0">
                        {r.is_admin_created ? (
                          <span className="font-bold text-gray-500">관리자 직접 등록</span>
                        ) : (
                          <>
                            <span className="font-bold text-brand-black">{r.author_name || "-"}</span>
                            <span className="block text-gray-500 font-mono break-all">{r.author_email || "-"}</span>
                            <span className="block text-gray-500">{formatPhoneKR(r.author_phone || "")}</span>
                          </>
                        )}
                      </dd>
                      <dt className="text-gray-500">작성일</dt>
                      <dd className="tabular-nums text-gray-700">{r.created_at?.slice(0, 10)}</dd>
                    </dl>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <button type="button" onClick={() => openReviewEdit(r)} className="col-span-2 min-h-11 inline-flex items-center justify-center gap-1.5 bg-brand-black text-white rounded-lg text-sm font-bold hover:bg-brand-point hover:text-black transition-colors">
                        <Pencil size={14} /> 수정
                      </button>
                      <button type="button" onClick={() => deleteReview(r.id)} className="min-h-11 inline-flex items-center justify-center gap-1.5 bg-red-50 text-danger rounded-lg text-sm font-bold hover:bg-danger hover:text-white transition-colors">
                        <Trash2 size={14} /> 삭제
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* 후기 등록/수정 모달 */}
              {reviewFormOpen && (
                <div className="fixed inset-0 z-[220] bg-black/50 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
                  <div className="bg-white rounded-none md:rounded-2xl shadow-2xl w-full h-[100dvh] md:h-auto max-w-none md:max-w-lg max-h-none md:max-h-[90vh] overflow-y-auto p-4 md:p-7">
                    <div className="flex items-center justify-between mb-5">
                      <h3 className="font-black text-lg md:text-xl text-brand-black">
                        {reviewEditId ? `후기 수정 #${reviewEditId}` : "새 후기 등록"}
                      </h3>
                      <button type="button" onClick={() => setReviewFormOpen(false)} className="w-11 h-11 -mr-2 flex items-center justify-center rounded-lg text-gray-500 hover:text-brand-black hover:bg-gray-50 transition-colors" aria-label="닫기">
                        <X size={22} />
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">성별</label>
                        <div className="flex gap-2">
                          {(["남성", "여성"] as const).map(g => (
                            <button
                              key={g} type="button"
                              onClick={() => setReviewForm(f => ({ ...f, gender: g }))}
                              className={`flex-1 py-2.5 rounded-lg text-sm font-bold border transition-colors ${
                                reviewForm.gender === g
                                  ? (g === "남성" ? "bg-info/15 border-info text-info" : "bg-rose-100 border-rose-400 text-rose-600")
                                  : "border-gray-200 text-gray-500"
                              } min-h-11 md:min-h-0`}
                            >
                              {g}
                            </button>
                          ))}
                        </div>
                      </div>

                      <FormField
                        label="나이대"
                        value={reviewForm.age_group}
                        onChange={v => setReviewForm(f => ({ ...f, age_group: v }))}
                        placeholder="예: 30대 초반"
                      />

                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">별점</label>
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3, 4, 5].map(i => (
                            <button key={i} type="button" onClick={() => setReviewForm(f => ({ ...f, rating: i }))} aria-label={`${i}점`} className="min-w-11 min-h-11 md:min-w-0 md:min-h-0 inline-flex items-center justify-center">
                              <Star size={26} className={i <= reviewForm.rating ? "fill-brand-point text-brand-point-ink" : "text-gray-200"} />
                            </button>
                          ))}
                        </div>
                      </div>

                      <FormField
                        label="후기 내용"
                        value={reviewForm.content}
                        onChange={v => setReviewForm(f => ({ ...f, content: v }))}
                        textarea
                      />
                    </div>

                    <button
                      type="button" onClick={saveReview}
                      className="w-full mt-6 bg-brand-black text-white py-3.5 rounded-xl font-black text-sm hover:bg-brand-point hover:text-brand-black transition-colors min-h-11 md:min-h-0"
                    >
                      {reviewEditId ? "수정 완료" : "등록하기"}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* === 로그 관리 === */}
          {tab === "logs" && (
            <section>
              <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                <div>
                  <h2 className="text-xl md:text-2xl font-black flex items-center gap-2"><FileText size={20} /> 로그 관리</h2>
                  <p className="text-sm text-gray-500 font-medium mt-1">
                    관리자 활동 이력 — 총 <span className="font-black">{logsTotal.toLocaleString()}</span>건 (최신 {logs.length}건 표시)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadLogs}
                  disabled={logsLoading}
                  className="px-3 py-2 rounded-lg border border-gray-200 text-sm font-bold bg-white hover:border-brand-point hover:text-brand-point-ink disabled:opacity-50 min-h-11 md:min-h-0 md:h-10"
                >
                  {logsLoading ? "조회 중..." : "새로고침"}
                </button>
              </div>

              {/* 필터 */}
              <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 mb-4 md:mb-5 grid grid-cols-2 md:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">시작일</label>
                  <input type="date" value={logFromDate} onChange={e => setLogFromDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0 md:h-10" aria-label="시작일" />
                </div>
                <div>
                  <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">종료일</label>
                  <input type="date" value={logToDate} onChange={e => setLogToDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0 md:h-10" aria-label="종료일" />
                </div>
                <div>
                  <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">관리자 ID</label>
                  <input type="text" placeholder="예: admin" value={logAdminFilter}
                    onChange={e => setLogAdminFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0 md:h-10" />
                </div>
                <div>
                  <label className="block text-[13px] md:text-sm font-bold text-gray-500 mb-1.5">활동 유형</label>
                  <select value={logActionFilter} onChange={e => setLogActionFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white min-h-11 md:min-h-0 md:h-10" aria-label="활동 유형">
                    <option value="">전체</option>
                    <option value="login">로그인</option>
                    <option value="logout">로그아웃</option>
                    <option value="login_fail">로그인 실패</option>
                    <option value="create">등록</option>
                    <option value="update">수정</option>
                    <option value="delete">삭제</option>
                    <option value="view">조회</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button type="button"
                    onClick={() => { setLogFromDate(""); setLogToDate(""); setLogAdminFilter(""); setLogActionFilter(""); }}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm font-bold bg-white hover:bg-gray-50 min-h-11 md:min-h-0 md:h-10">
                    초기화
                  </button>
                </div>
              </div>

              {/* 로그 테이블 — 모바일: 같은 행을 카드로 쌓아 보여준다(펼침 state·핸들러 하나) */}
              <div className="md:bg-white md:rounded-2xl md:border md:border-gray-200 md:overflow-auto md:max-h-[calc(100vh-220px)]">
                <table className="block md:table w-full text-xs md:text-sm md:whitespace-nowrap">
                  <thead className="hidden md:table-header-group bg-gray-50 text-gray-600 font-bold md:sticky md:top-0 md:z-10">
                    <tr>
                      {["일시", "관리자", "IP", "활동", "대상", "요약", "상세"].map(h => (
                        <th key={h} className="text-left px-3 py-3 first:pl-5">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="block md:table-row-group space-y-3 md:space-y-0">
                    {logs.length === 0 && (
                      <tr className="block md:table-row bg-white rounded-2xl border border-gray-200 md:border-0 md:rounded-none"><td colSpan={7} className="block md:table-cell text-center text-sm text-gray-500 py-10">
                        {logsLoading ? "조회 중..." : "표시할 로그가 없습니다."}
                      </td></tr>
                    )}
                    {logs.map(row => {
                      const isHighlight = row.action === "delete" || row.action === "login_fail";
                      const expanded = logExpanded.has(row.id);
                      const actionMeta: Record<string, { label: string; tone: string }> = {
                        login: { label: "로그인", tone: "bg-blue-100 text-blue-800" },
                        logout: { label: "로그아웃", tone: "bg-gray-200 text-gray-700" },
                        login_fail: { label: "로그인 실패", tone: "bg-red-100 text-red-700" },
                        create: { label: "등록", tone: "bg-emerald-100 text-emerald-800" },
                        update: { label: "수정", tone: "bg-amber-100 text-amber-800" },
                        delete: { label: "삭제", tone: "bg-red-100 text-red-700" },
                        view: { label: "조회", tone: "bg-gray-100 text-gray-600" },
                      };
                      const meta = actionMeta[row.action] ?? { label: row.action, tone: "bg-gray-100 text-gray-600" };
                      const detailEntries = row.detail && typeof row.detail === "object" ? Object.entries(row.detail) : [];
                      const hasChange = !!(row.before_value || row.after_value);
                      const hasDetail = hasChange || detailEntries.length > 0;
                      return (
                        <Fragment key={row.id}>
                          {/* 상세가 있는 행은 행 전체가 [상세 보기/닫기] — 토글 핸들러는 예전 버튼의 것 그대로, 버튼 클릭도 여기로 전달됨 */}
                          <tr
                            onClick={hasDetail ? () => setLogExpanded(prev => {
                              const next = new Set(prev);
                              if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
                              return next;
                            }) : undefined}
                            className={`flex flex-col md:table-row rounded-2xl border border-gray-200 p-4 md:p-0 md:rounded-none md:border-0 md:border-t md:border-gray-100 ${hasDetail ? "md:cursor-pointer" : ""} ${isHighlight ? "bg-red-50/40 hover:bg-red-50" : "bg-white md:bg-transparent hover:bg-gray-50 md:even:bg-gray-50/50 md:hover:bg-brand-point/5"}`}>
                            <td className="order-3 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 md:first:pl-5 text-gray-600 tabular-nums"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">일시</span>{formatKST(row.created_at)}</td>
                            <td className="order-4 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 font-bold"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">관리자</span>{row.admin_id || "-"}</td>
                            <td className="order-5 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 text-gray-500 tabular-nums"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">IP</span>{row.ip || "-"}</td>
                            <td className="order-1 md:table-cell md:px-3 md:py-3">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-black ${meta.tone}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td className="order-6 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 text-gray-700">
                              <span className="md:hidden text-gray-500 font-medium flex-shrink-0">대상</span>
                              {row.target_type ? `${row.target_type}${row.target_id ? ` #${row.target_id}` : ""}` : "-"}
                            </td>
                            <td className={`order-2 mt-1.5 mb-2 md:m-0 text-[15px] md:text-xs leading-snug md:leading-normal break-keep md:table-cell md:px-3 md:py-3 md:max-w-[28rem] whitespace-normal ${isHighlight ? "font-bold text-red-700" : "font-bold md:font-normal"}`}>
                              {row.summary || "-"}
                            </td>
                            <td className="order-7 pt-2 md:pt-0 md:table-cell md:px-3 md:py-3">
                              {hasDetail ? (
                                <button type="button" aria-expanded={expanded}
                                  className="w-full md:w-auto rounded-lg md:rounded-none border border-gray-200 md:border-0 text-sm md:text-xs font-bold text-brand-point-ink md:underline min-h-11 md:min-h-0">
                                  {expanded ? "상세 닫기" : "상세 보기"}
                                </button>
                              ) : <span className="hidden md:inline text-gray-500 text-xs">—</span>}
                            </td>
                          </tr>
                          {expanded && (
                            <tr className="block md:table-row -mt-1 md:mt-0 rounded-2xl md:rounded-none border border-gray-200 md:border-0 md:border-t md:border-gray-100 bg-gray-50 md:bg-gray-50/60">
                              <td colSpan={7} className="block md:table-cell p-4 md:px-5 md:py-4 text-xs">
                                {/* 상세 정보 — 파티 삭제·예약 취소·환불 기록: 파티·회원·결제·처리 결과를 "항목: 값"으로 */}
                                {detailEntries.length > 0 && (
                                  <div className={hasChange ? "mb-3" : ""}>
                                    <p className="font-black text-gray-500 mb-1">상세 정보</p>
                                    <dl className="bg-white border border-gray-200 rounded-lg p-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-[13px] md:text-xs">
                                      {detailEntries.map(([label, value]) => (
                                        <Fragment key={label}>
                                          <dt className="font-bold text-gray-500">{label}</dt>
                                          <dd className="text-gray-800 whitespace-normal break-words min-w-0">{String(value)}</dd>
                                        </Fragment>
                                      ))}
                                    </dl>
                                  </div>
                                )}
                                {hasChange && (
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div>
                                      <p className="font-black text-gray-500 mb-1">변경 전</p>
                                      <pre className="bg-white border border-gray-200 rounded-lg p-3 overflow-auto max-h-60 whitespace-pre-wrap break-words text-xs text-gray-700">
                                        {row.before_value ? JSON.stringify(row.before_value, null, 2) : "(없음)"}
                                      </pre>
                                    </div>
                                    <div>
                                      <p className="font-black text-gray-500 mb-1">변경 후</p>
                                      <pre className="bg-white border border-gray-200 rounded-lg p-3 overflow-auto max-h-60 whitespace-pre-wrap break-words text-xs text-gray-700">
                                        {row.after_value ? JSON.stringify(row.after_value, null, 2) : "(없음)"}
                                      </pre>
                                    </div>
                                  </div>
                                )}
                                {row.user_agent && (
                                  <p className="text-xs text-gray-500 mt-2 truncate" title={row.user_agent}>UA: {row.user_agent}</p>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[13px] md:text-sm text-gray-500 mt-3">
                <Search size={11} className="inline mr-1" />
                삭제 / 로그인 실패는 붉은색으로 강조됩니다. 파티 삭제·예약 취소·환불은 [상세 보기]에서 파티·회원·결제·처리 결과를 볼 수 있습니다. 조회 항목은 최대 300건까지, 전체 건수는 헤더에 표시됩니다.
              </p>
            </section>
          )}

          {/* === 취소요청 (승인제 환불 관리) v7.0 === */}
          {tab === "cancel_requests" && (() => {
            const reqRows  = bookings.filter(b => b.status === "cancel_requested");
            const doneRows = bookings.filter(b => b.status === "refund_completed");
            const q = cancelSearch.trim().toLowerCase();
            const matchQ = (b: BookingRow) => !q || [b.userName, b.userEmail, b.userPhone].some(v => (v || "").toLowerCase().includes(q));
            const rows = [...reqRows, ...doneRows]
              .filter(matchQ)
              .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
            return (
              <section>
                {/* 상단 고정 강조 문구 — 처리 순서 (api/payments/cancel-request.php → api/admin/bookings.php approve_refund → cancel).
                    환불 금액은 요청한 날 기준으로 고정(cancel-request.php 가 저장) */}
                <div className="bg-red-50 border-2 border-red-200 rounded-xl p-4 md:p-5 mb-5 text-sm md:text-base font-medium text-brand-black leading-relaxed break-keep">
                  <p className="font-black mb-2">취소요청 처리 순서</p>
                  <ol className="list-decimal pl-5 space-y-1.5">
                    <li>회원이 마이페이지에서 취소요청을 하면 이 목록에 <strong>취소요청</strong>으로 올라옵니다. 이때는 아직 결제가 취소되지 않습니다.</li>
                    <li>
                      <strong>[취소승인처리]</strong>를 누르면 환불이 진행되고 상태가 <strong>환불 완료</strong>로 바뀝니다.
                      <ul className="list-disc pl-5 mt-1 space-y-1">
                        <li><strong>카드 결제</strong>: &apos;환불받을 금액&apos;만큼 카드 결제가 자동으로 취소됩니다.</li>
                        <li><strong>무통장 입금</strong>: 자동 환불이 되지 않습니다. 고객에게 연락해 환불 계좌를 받고 &apos;환불받을 금액&apos;을 직접 송금한 뒤 눌러 주세요.</li>
                        <li>환불 금액은 <strong>회원이 취소요청한 날</strong> 기준으로 정해져 있습니다(표의 &apos;환불받을 금액&apos;). [취소승인처리]를 늦게 눌러도 금액은 바뀌지 않습니다. 금액이 0원이면 결제 취소 없이 환불 완료로만 바뀝니다.</li>
                      </ul>
                    </li>
                    <li>
                      <span className="text-red-600 font-bold">환불 완료 후 반드시 [예약 / 신청 현황]에서 해당 참가자를 [취소] 처리해야 합니다.</span>{" "}
                      그래야 인원이 1명 줄고(-1) 고객에게 취소 완료 문자가 발송됩니다. [취소] 처리한 건은 이 목록에서 사라집니다.
                    </li>
                  </ol>
                </div>

                {/* 헤더 + 카운트 + 검색 */}
                <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                  <div>
                    <h2 className="text-xl md:text-2xl font-black flex items-center gap-2"><RotateCcw size={20} /> 취소요청</h2>
                    <p className="text-sm text-gray-500 font-medium mt-1">
                      취소요청 <span className="font-bold text-danger">{reqRows.length}</span>명 · 환불 완료 <span className="font-bold text-brand-point-ink">{doneRows.length}</span>명
                    </p>
                  </div>
                  <div className="relative w-full md:w-auto">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input value={cancelSearch} onChange={e => setCancelSearch(e.target.value)} placeholder="이름·이메일·연락처 검색"
                      className="pl-9 pr-3 py-2 rounded-lg border border-gray-200 text-base md:text-sm font-medium bg-white w-full sm:w-56 md:w-64 min-h-11 md:min-h-0 md:h-10" aria-label="취소요청 검색" />
                  </div>
                </div>

                {/* 테이블 — 모바일: 같은 행을 카드로 쌓아 보여준다(환불 금액 계산·승인 핸들러 하나) */}
                <div className="md:bg-white md:rounded-2xl md:border md:border-gray-200 md:overflow-hidden">
                  <div className="md:overflow-auto md:max-h-[calc(100vh-220px)]">
                    <table className="block md:table w-full text-xs md:text-sm md:whitespace-nowrap">
                      <thead className="hidden md:table-header-group bg-gray-50 text-gray-500 font-bold md:sticky md:top-0 md:z-10">
                        <tr>
                          {["파티 정보", "결제일", "결제 금액", "환불받을 금액", "이메일", "이름", "연락처", "결제 방식", "상태", "관리"].map(h => (
                            <th key={h} className={`${h === "결제 금액" || h === "환불받을 금액" ? "text-right" : "text-left"} px-3 py-3 first:pl-5 md:first:pl-7`}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="block md:table-row-group space-y-3 md:space-y-0">
                        {rows.length === 0 && (
                          <tr className="block md:table-row bg-white rounded-2xl border border-gray-200 md:border-0 md:rounded-none"><td colSpan={10} className="block md:table-cell text-center text-gray-500 py-8 text-sm md:text-xs">취소요청 내역이 없습니다.</td></tr>
                        )}
                        {rows.map(b => {
                          const party   = PARTIES.find(p => p.id === b.partyId);
                          const isVbank = b.paymentMethod === "vbank";
                          const done    = b.status === "refund_completed";
                          // 환불받을 금액 — 환불 완료 건은 실제 환불액, 취소요청 건은 요청한 날 기준으로 서버가 저장한 금액
                          // (저장값이 없는 예전 요청은 요청 시각 기준으로 계산 — api/admin/bookings.php approve_refund 와 같은 규칙)
                          const refund = done && typeof b.refundAmount === "number"
                            ? { refund: b.refundAmount, label: typeof b.refundRequestRate === "number" ? refundRateLabel(b.refundRequestRate) : "환불액" }
                            : typeof b.refundRequestAmount === "number"
                              ? { refund: b.refundRequestAmount, label: refundRateLabel(b.refundRequestRate ?? 0) }
                              : party
                                ? calculateRefund(b.total ?? party.price ?? 0, party.calendarDate, b.cancelRequestedAt ? new Date(b.cancelRequestedAt) : undefined)
                                : null;
                          return (
                            <tr key={b.id} className="flex flex-col md:table-row bg-white rounded-2xl border border-gray-200 p-4 md:p-0 md:rounded-none md:border-0 md:border-t md:border-gray-100 hover:bg-gray-50 md:even:bg-gray-50/50 md:hover:bg-brand-point/5">
                              <td className="order-2 mt-1.5 md:mt-0 md:table-cell md:px-3 md:py-3 md:first:pl-5 md:first:pl-7">
                                <div className="font-bold text-[15px] md:text-xs leading-snug break-keep">{party?.title ?? `파티 #${b.partyId}`}</div>
                                <div className="text-gray-500 text-[13px] md:text-xs">{party?.dateString ?? "-"}</div>
                              </td>
                              <td className="order-7 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 text-gray-500"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">결제일</span>{b.createdAt?.slice(0, 10)}</td>
                              <td className="order-8 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 md:text-right tabular-nums"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">결제 금액</span>₩{(b.total ?? party?.price ?? 0).toLocaleString()}</td>
                              <td className="order-3 flex items-baseline justify-between gap-3 mt-2 mb-1.5 md:m-0 md:table-cell md:px-3 md:py-3 md:text-right tabular-nums font-black text-brand-point-ink text-lg md:text-xs">
                                <span className="md:hidden text-[13px] font-bold text-gray-500">환불받을 금액</span>
                                <span>₩{(refund?.refund ?? 0).toLocaleString()}
                                {refund && <span className="text-gray-500 font-medium text-xs"> ({refund.label})</span>}</span>
                              </td>
                              <td className="order-6 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 font-mono md:max-w-[200px] md:truncate" title={b.userEmail}><span className="md:hidden text-gray-500 font-medium flex-shrink-0">이메일</span><span className="min-w-0 break-all text-right md:text-left">{b.userEmail}</span></td>
                              <td className="order-4 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 font-bold md:text-brand-black"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">이름</span>{b.userName}</td>
                              <td className="order-5 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 tabular-nums"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">연락처</span>{formatPhoneKR(b.userPhone)}</td>
                              <td className="order-9 flex justify-between gap-3 py-0.5 text-[13px] md:text-xs md:table-cell md:px-3 md:py-3 font-bold"><span className="md:hidden text-gray-500 font-medium flex-shrink-0">결제 방식</span>{isVbank ? "무통장 입금" : "카드"}</td>
                              <td className="order-1 md:table-cell md:px-3 md:py-3">
                                <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-black ${done ? "bg-gray-200 text-gray-600" : "bg-[#f4cccc] text-danger"}`}>
                                  {done ? "환불 완료" : "취소요청"}
                                </span>
                              </td>
                              <td className="order-10 pt-3 md:pt-0 md:table-cell md:px-3 md:py-3">
                                {done ? (
                                  <span className="inline-flex items-center gap-1 text-gray-500 font-bold text-[13px] md:text-xs"><CheckCircle2 size={13} /> 환불 완료</span>
                                ) : (
                                  <button type="button" onClick={() => approveCancelRequest(b.userEmail, b.id, isVbank)}
                                    className="w-full md:w-auto justify-center inline-flex items-center gap-1 bg-danger text-white px-2.5 md:px-3 py-1.5 rounded-lg text-sm md:text-xs font-black hover:brightness-110 transition-all min-h-11 md:min-h-0">
                                    <RotateCcw size={11} /> 취소승인처리
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* === 업무 메모 (포스트잇) === */}
          {tab === "memos" && (
            <section>
              <div className="flex items-end justify-between mb-4 md:mb-5 flex-wrap gap-3">
                <div>
                  <h2 className="text-xl md:text-2xl font-black tracking-tight">업무 메모</h2>
                  <p className="text-[13px] md:text-sm text-gray-500 mt-1">
                    모든 관리자 계정이 공유하는 메모판입니다. 클릭하여 수정, 색상 변경, 삭제할 수 있습니다.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setMemoNewOpen(true); setMemoNewContent(""); setMemoNewColor(MEMO_COLORS[0]); }}
                  className="inline-flex items-center gap-2 bg-brand-point hover:brightness-110 text-black px-4 py-2.5 rounded-xl font-bold text-sm transition-all min-h-11 md:min-h-0 md:h-10"
                >
                  <Plus size={16} /> 새 메모 추가
                </button>
              </div>

              {/* 새 메모 입력창 (모달 대신 인라인 카드) */}
              {memoNewOpen && (
                <div
                  className="mb-5 p-5 rounded-2xl shadow-xl border border-gray-200 transform -rotate-1 [background:var(--memo-bg)]"
                  style={{ "--memo-bg": memoNewColor } as React.CSSProperties}
                >
                  <textarea
                    autoFocus
                    aria-label="새 메모 내용"
                    value={memoNewContent}
                    onChange={e => setMemoNewContent(e.target.value)}
                    placeholder="메모 내용을 입력하세요..."
                    rows={4}
                    maxLength={5000}
                    className="w-full bg-transparent border-none outline-none resize-none text-base md:text-sm md:text-base text-gray-800 font-medium placeholder:text-gray-500 leading-relaxed font-gaegu"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-black/10">
                    <div className="flex gap-1.5">
                      {MEMO_COLORS.map(c => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setMemoNewColor(c)}
                          className={`w-6 h-6 rounded-full border transition-all [background:var(--memo-swatch)] ${memoNewColor === c ? "ring-2 ring-offset-2 ring-gray-700 scale-110" : "border-gray-300 hover:scale-110"}`}
                          style={{ "--memo-swatch": c } as React.CSSProperties}
                          aria-label={`색상 ${c}`}
                        />
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => { setMemoNewOpen(false); setMemoNewContent(""); }}
                        className="px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-black/5 rounded-md transition-colors min-h-11 md:min-h-0"
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        onClick={createMemo}
                        className="inline-flex items-center gap-1 px-4 py-1.5 text-xs font-black bg-brand-black text-white hover:bg-brand-point hover:text-black rounded-md transition-colors min-h-11 md:min-h-0"
                      >
                        <Save size={12} /> 저장
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 메모 그리드 */}
              {memos.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center">
                  <StickyNote size={32} className="text-gray-500 mx-auto mb-3" />
                  <p className="text-sm text-gray-500">등록된 메모가 없습니다. 우측 상단 [새 메모 추가] 버튼으로 시작하세요.</p>
                </div>
              ) : (
                /*
                  메모 그리드 — PC 4열, 태블릿 3, 모바일 2/1.
                  카드 높이 고정 h-64 (256px) — 내용 길어도 카드 자체는 일정.
                  내부 본문 영역만 overflow-y-auto 로 스크롤.
                  스크롤바: 평소엔 거의 투명, 호버 시 진해짐 (포스트잇 감성 유지)
                */
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-5">
                  {memos.map((m, idx) => {
                    const editing = memoEditingId === m.id;
                    // 자연스러운 포스트잇 느낌 — id 기반 약간의 회전
                    const tilt = ((m.id % 5) - 2) * 0.6; // -1.2 ~ 1.2deg
                    return (
                      <div
                        key={m.id}
                        className={`relative p-4 md:p-5 rounded-md shadow-md hover:shadow-xl transition-all duration-200 group h-64 flex flex-col [background:var(--memo-bg)] [transform:var(--memo-transform)] ${editing ? "ring-2 ring-brand-point" : ""}`}
                        style={{
                          "--memo-bg": m.color || "#FEF9C3",
                          "--memo-transform": editing ? "rotate(0deg) scale(1.02)" : `rotate(${tilt}deg)`,
                        } as React.CSSProperties}
                      >
                        {/* 핀 / 코너 효과 — 카드 외부로 살짝 (overflow-visible) */}
                        <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-red-500 shadow-md opacity-70 group-hover:opacity-90 z-10" />

                        {/*
                          본문 영역 — flex-1 로 카드 잔여 공간 채움.
                          min-h-0  : flex item 이 max-content 로 부풀지 않게 (overflow 트리거 필수)
                          -mr-2 pr-2 : 스크롤바가 본문을 가리지 않게 시각 보정
                          스크롤바 webkit 커스텀: 평소 transparent thumb, 호버 시 black/20
                        */}
                        {editing ? (
                          <textarea
                            autoFocus
                            aria-label={`메모 #${m.id} 수정`}
                            value={memoDraft}
                            onChange={e => setMemoDraft(e.target.value)}
                            maxLength={5000}
                            className="flex-1 min-h-0 -mr-2 pr-2 w-[calc(100%+0.5rem)] bg-transparent border-none outline-none resize-none text-base md:text-sm md:text-base text-gray-800 font-medium leading-relaxed font-gaegu overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-black/20 focus:[&::-webkit-scrollbar-thumb]:bg-black/20"
                          />
                        ) : (
                          <div
                            onClick={() => startEditMemo(m)}
                            className="flex-1 min-h-0 -mr-2 pr-2 cursor-text whitespace-pre-wrap break-words text-sm md:text-base text-gray-800 font-medium leading-relaxed font-gaegu overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full group-hover:[&::-webkit-scrollbar-thumb]:bg-black/20 hover:[&::-webkit-scrollbar-thumb]:bg-black/30"
                          >
                            {m.content}
                          </div>
                        )}

                        {/* 작성자/수정시각 노출 제거 — 추적은 admin_activity 로그(로그관리 탭)에 기록됨 */}

                        {/* 하단 액션 영역 — flex item (absolute 제거, 항상 카드 바닥에 고정) */}
                        <div className="mt-3 pt-2 border-t border-black/10 flex items-center justify-between flex-shrink-0">
                          {/* 색상 팔레트 */}
                          <div className="flex gap-1">
                            {MEMO_COLORS.map(c => (
                              <button
                                key={c}
                                type="button"
                                onClick={(e) => { e.stopPropagation(); updateMemoColor(m.id, c); }}
                                className={`w-3.5 h-3.5 rounded-full border transition-all [background:var(--memo-swatch)] ${m.color === c ? "ring-1 ring-offset-1 ring-gray-700" : "border-gray-400/50 hover:scale-125"}`}
                                style={{ "--memo-swatch": c } as React.CSSProperties}
                                aria-label={`색상 ${c}`}
                              />
                            ))}
                          </div>
                          {/* 수정/삭제 */}
                          <div className="flex gap-1">
                            {editing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setMemoEditingId(null); }}
                                  className="p-1.5 hover:bg-black/10 rounded text-gray-700 transition-colors"
                                  aria-label="취소"
                                >
                                  <X size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); saveEditMemo(); }}
                                  className="p-1.5 bg-brand-black text-white hover:bg-brand-point hover:text-black rounded transition-colors"
                                  aria-label="저장"
                                >
                                  <Save size={13} />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); startEditMemo(m); }}
                                  className="p-1.5 hover:bg-black/10 rounded text-gray-700 transition-colors opacity-0 group-hover:opacity-100"
                                  aria-label="수정"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); deleteMemo(m.id); }}
                                  className="p-1.5 hover:bg-red-500 hover:text-white rounded text-gray-700 transition-colors opacity-0 group-hover:opacity-100"
                                  aria-label="삭제"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* 첫번째 카드 idx 표시 (디버깅) */}
                        <span className="sr-only">메모 #{m.id} ({idx + 1}/{memos.length})</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

        </motion.div>
      </main>
      </div>

      {/* 무통장 입금 확인 — 실제 입금액 입력 모달 (탭 바깥에 렌더해 모든 탭에서 노출) */}
      {vbankModal && (
        <div className="fixed inset-0 z-[220] bg-black/50 backdrop-blur-sm flex items-center justify-center p-0 md:p-4">
          <div className="bg-white rounded-none md:rounded-2xl shadow-2xl w-full h-[100dvh] md:h-auto max-w-none md:max-w-sm overflow-y-auto flex flex-col p-4 md:p-7">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-black text-lg md:text-xl text-brand-black">무통장 입금 확인</h3>
              <button type="button" onClick={() => setVbankModal(null)} disabled={vbankSubmitting} className="w-11 h-11 -mr-2 flex items-center justify-center rounded-lg text-gray-500 hover:text-brand-black hover:bg-gray-50 transition-colors disabled:opacity-40" aria-label="닫기">
                <X size={22} />
              </button>
            </div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">실제 입금된 금액 (원)</label>
            <input
              type="text" inputMode="numeric" autoFocus
              value={vbankModal.amount}
              onChange={e => { const v = e.target.value; setVbankModal(m => (m ? { ...m, amount: v } : m)); setVbankError(""); }}
              onKeyDown={e => { if (e.key === "Enter") submitVBankBooking(); }}
              className="w-full px-4 py-3 rounded-lg border border-gray-200 text-base font-bold tabular-nums focus:ring-2 focus:ring-brand-point outline-none min-h-11 md:min-h-0"
            />
            <p className="text-[13px] md:text-sm text-gray-500 mt-2">입력한 금액으로 결제금액이 변경되며, 해당 회원은 ‘확정 대기 중’(또는 프로필 대기)으로 전환됩니다. 파티 인원은 [참가확정] 때 +1 반영됩니다.</p>
            {vbankError && <p className="text-[13px] md:text-sm font-bold text-red-600 mt-2">{vbankError}</p>}
            <div className="flex gap-2 mt-auto pt-5 md:mt-5 md:pt-0">
              <button type="button" onClick={() => setVbankModal(null)} disabled={vbankSubmitting} className="flex-1 py-2.5 rounded-lg border border-gray-200 text-base md:text-sm font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 min-h-12 md:min-h-0">취소</button>
              <button type="button" onClick={submitVBankBooking} disabled={vbankSubmitting} className="flex-[2] md:flex-1 py-2.5 rounded-lg bg-brand-point text-brand-black text-base md:text-sm font-black hover:brightness-95 disabled:opacity-50 min-h-12 md:min-h-0">{vbankSubmitting ? "처리 중..." : "결제확인"}</button>
            </div>
          </div>
        </div>
      )}

      {/* === 운영 현황 팝업 (v7.0) — 진입 시 실시간 집계. 데이터는 이미 로드된 상태에서 클라 계산 === */}
      <AnimatePresence>
        {showOpsPopup && (() => {
          const today = opsTodayKey();
          const ym = today.slice(0, 7);
          const newMembers = users.filter(u => (u.created_at || "").startsWith(today)).length;
          const monthParties = PARTIES.filter(p => (p.calendarDate || "").startsWith(ym)).length;
          // 홈페이지에 현재 노출 중인(=만료되지 않은) 파티만 집계 대상으로 — 종료 후 방치된 과거 신청건이 섞여
          // 홈페이지 현황과 어긋나 보이는 문제 방지 (홈페이지 노출 기준과 동일하게 partyVisibility 재사용)
          const visiblePartyIds = new Set(
            PARTIES.filter(p => partyVisibility(p) !== "expired").map(p => p.id)
          );
          // 참가확정 완료는 이미 모집종료(행사일 경과)된 파티까지 포함되면 "지금 필요한 현황"이 아니게
          // 되므로, 아직 행사일이 지나지 않은(active) 파티만 집계 — 다른 상태(입금확인중/결제완료/확정대기중)는
          // 기존 visiblePartyIds 범위 그대로 유지.
          const activePartyIds = new Set(
            PARTIES.filter(p => partyVisibility(p) === "active").map(p => p.id)
          );
          const byStatusGender = (st: string, g: string) => {
            const idSet = st === "confirmed" ? activePartyIds : visiblePartyIds;
            return bookings.filter(b => b.status === st && b.userGender === g && idSet.has(b.partyId)).length;
          };
          const cancelReq = bookings.filter(b => b.status === "cancel_requested").length;
          const newMemos = memos.filter(m => (m.created_at || "").slice(0, 10) === today).length;
          // 변동 없음(0) → 검정 / 변동 있음(0 초과) → 빨강 (청록 포인트색은 시인성 낮아 교체)
          const Num = ({ v }: { v: number }) => <span className={`font-black ${v === 0 ? "text-black" : "text-red-600"} text-xl md:text-2xl align-middle mx-0.5`}>{v}</span>;
          const PARTY_STATUS_ROWS = ["vbank_pending", "paid_pending_profile", "pending_approval", "confirmed"] as const;
          return (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={closeOpsPopup}
              className="fixed inset-0 z-[220] bg-black/50 backdrop-blur-sm flex items-center justify-center p-0 md:p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.94, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.94, y: 16 }}
                transition={{ type: "spring", stiffness: 260, damping: 24 }}
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-none md:rounded-3xl shadow-2xl w-full h-[100dvh] md:h-auto max-w-none md:max-w-lg max-h-none md:max-h-[90vh] overflow-y-auto flex flex-col p-4 md:p-7"
              >
                <h3 className="font-black text-lg md:text-xl text-brand-black">현재 운영 현황입니다.</h3>
                <p className="text-[13px] md:text-sm text-gray-500 font-bold mb-3 md:mb-4">({opsNow} 기준)</p>

                <div className="space-y-3 md:space-y-4 text-sm md:text-base text-gray-700 font-medium">
                  {/* 오늘자 기본 현황 */}
                  <div>
                    <p className="font-black text-brand-black mb-1.5">[오늘자 기본 현황]</p>
                    <ul className="space-y-1 pl-1">
                      <li>• 신규 가입 회원 : <Num v={newMembers} />명</li>
                      <li>• 이번달 진행 중인 파티 : <Num v={monthParties} />개</li>
                    </ul>
                  </div>
                  {/* 파티 신청 현황 — 표 형태로 정리해 성별/상태별 숫자를 한눈에 비교 가능하도록 구성 */}
                  <div>
                    <p className="font-black text-brand-black mb-1.5">[파티 신청 현황]</p>
                    <div className="rounded-xl border border-gray-100 overflow-hidden">
                      <div className="grid grid-cols-[1fr_40px_40px_44px] items-center gap-1 px-3 py-1 bg-gray-50 text-xs md:text-xs font-bold text-gray-500">
                        <span>상태</span>
                        <span className="text-center">남</span>
                        <span className="text-center">여</span>
                        <span className="text-center">합계</span>
                      </div>
                      {PARTY_STATUS_ROWS.map((st, i) => {
                        const m = byStatusGender(st, "남성");
                        const f = byStatusGender(st, "여성");
                        const sum = m + f;
                        return (
                          <div
                            key={st}
                            className={`grid grid-cols-[1fr_40px_40px_44px] items-center gap-1 px-3 py-1.5 ${i > 0 ? "border-t border-gray-100" : ""}`}
                          >
                            <span className={`inline-flex w-fit items-center px-2 py-0.5 rounded-full text-xs font-black whitespace-nowrap ${STATUS_LABEL[st].tone}`}>
                              {STATUS_LABEL[st].label}
                            </span>
                            <span className={`text-center font-black text-sm md:text-base ${m === 0 ? "text-black" : "text-red-600"}`}>{m}</span>
                            <span className={`text-center font-black text-sm md:text-base ${f === 0 ? "text-black" : "text-red-600"}`}>{f}</span>
                            <span className={`text-center font-black text-sm md:text-base ${sum === 0 ? "text-gray-500" : "text-brand-black"}`}>{sum}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {/* 업무 확인 필요 */}
                  <div>
                    <p className="font-black text-brand-black mb-1.5">[업무 확인 필요]</p>
                    <ul className="space-y-1 pl-1">
                      <li>• 취소 요청 : <Num v={cancelReq} />건</li>
                      <li>• 인증 심사 대기 : <Num v={verifySummary.pendingCount} />건</li>
                      <li>• 신규 업무 메모 : <Num v={newMemos} />건</li>
                      <li>• 시스템 에러 : <Num v={opsErrorCount} />건 {opsErrorCount === 0 ? <span className="text-emerald-600 font-bold">(정상)</span> : (
                        <button type="button" onClick={ackOpsErrors} disabled={opsErrorAcking}
                          className="ml-1 align-middle bg-brand-black text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-brand-point hover:text-black transition-all disabled:opacity-50 min-h-11 md:min-h-0">
                          {opsErrorAcking ? "처리 중…" : "확인"}
                        </button>
                      )}</li>
                    </ul>
                    {/* 알림 문자 잔여 발송 가능 건수 — 충전 타이밍 놓쳐 문자 미발송되는 것 방지용 참고 정보 (조회 전용).
                        다날(포트원) 본인인증은 잔여 건수 조회 API 가 없어 고정 안내만 — 에러로 오해하지 않도록 "조회 기능 없음"으로 적는다 */}
                    <p className="text-[13px] md:text-xs text-gray-500 font-medium mt-1.5 pl-1 break-keep">
                      <span className="block">회원가입 본인인증(다날) : 건수 조회 기능 없음 · 포트원 관리자 페이지에서 확인</span>
                      <span className="block">연동자동 문자(알리고) : {opsSmsRemainLms === null ? "확인 중" : `${opsSmsRemainLms.toLocaleString()}건`}</span>
                    </p>
                  </div>
                </div>

                {/* 하단 컨트롤 */}
                <div className="flex items-center justify-end gap-3 mt-auto md:mt-4 pt-3 md:pt-4 border-t border-gray-100">
                  <label className="flex items-center gap-2 min-h-11 md:min-h-0 text-[13px] md:text-sm font-bold text-gray-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={opsHideToday}
                      onChange={e => {
                        setOpsHideToday(e.target.checked);
                        if (e.target.checked) {
                          try { localStorage.setItem("hide_admin_popup", opsTodayKey()); } catch {}
                          setShowOpsPopup(false);
                        }
                      }}
                      className="w-5 h-5 md:w-4 md:h-4 accent-brand-point"
                    />
                    오늘 하루 열지 않기
                  </label>
                  <button type="button" onClick={closeOpsPopup}
                    className="px-5 py-2.5 rounded-xl font-black text-sm bg-brand-black text-white hover:bg-brand-point hover:text-black transition-colors min-h-11 md:min-h-0">
                    닫기
                  </button>
                </div>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

    </div>
  );
}
