import type { Metadata } from "next";
import { Suspense } from "react";
import { pageMetadata } from "../../lib/seo";
import AccountClient from "./AccountClient";

// 로그인 필요, 검색 노출 안 함, 사이트맵 제외(app/sitemap.ts 는 허용 목록 방식) — docs/specs/account-edit.md 2장
export const metadata: Metadata = pageMetadata({
  title: "회원정보 수정 | 어울림",
  description: "휴대폰 번호와 혼인여부를 바꿉니다.",
  path: "/mypage/account/",
  noindex: true,
});

export default function AccountPage() {
  return (
    <Suspense fallback={null}>
      <AccountClient />
    </Suspense>
  );
}
