"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { CheckCircle, XCircle, Loader2, Crown, ArrowLeft } from "lucide-react";
import { setAuthSession, getStoredUser } from "@/lib/api";

function PaymentResultContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState("loading"); // loading | success | failed | invalid
  const [orderId, setOrderId] = useState("");
  const [proExpiresAt, setProExpiresAt] = useState(null);

  const [isRenewal, setIsRenewal] = useState(false);
  const [daysAdded, setDaysAdded] = useState(30);
  const [paidAmount, setPaidAmount] = useState(null);
  const [packageLabel, setPackageLabel] = useState("");

  useEffect(() => {
    const vnpTxnRef = searchParams.get("vnp_TxnRef");
    const vnpSecureHash = searchParams.get("vnp_SecureHash");
    const vnpAmountRaw = Number(searchParams.get("vnp_Amount"));
    if (Number.isFinite(vnpAmountRaw) && vnpAmountRaw > 0) {
      setPaidAmount(Math.round(vnpAmountRaw / 100));
    }

    if (!vnpSecureHash || !vnpTxnRef) {
      setStatus("invalid");
      return;
    }

    setOrderId(vnpTxnRef);

    // Gọi backend để xác minh và cập nhật trạng thái
    const query = new URLSearchParams(searchParams).toString();
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/payment/vnpay-return?${query}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success) {
          setStatus("success");
          if (data.data?.proExpiresAt) {
            setProExpiresAt(new Date(data.data.proExpiresAt));
          }
          if (data.data?.isRenewal) {
            setIsRenewal(true);
          }
          if (data.data?.daysAdded) {
            setDaysAdded(data.data.daysAdded);
          }
          if (Number.isFinite(Number(data.data?.amount)) && Number(data.data.amount) > 0) {
            setPaidAmount(Number(data.data.amount));
          }
          if (data.data?.packageName) {
            setPackageLabel(String(data.data.packageName));
          }
          // Cập nhật user trong localStorage với thông tin Pro/VIP mới
          const storedUser = getStoredUser();
          if (storedUser) {
            setAuthSession({
              user: {
                ...storedUser,
                isPro: true,
                isVip: true,
                title: "VIP",
                proExpiresAt: data.data?.proExpiresAt,
                vipExpiresAt: data.data?.proExpiresAt,
              },
            });
          }
        } else {
          setStatus("failed");
        }
      })
      .catch(() => setStatus("failed"));
  }, [searchParams]);

  const formatDate = (date) => {
    if (!date) return "";
    return date.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  const formattedAmount = paidAmount
    ? new Intl.NumberFormat("vi-VN", {
        style: "currency",
        currency: "VND",
      }).format(paidAmount)
    : "99.000 ₫";

  const resolvedPackageLabel = packageLabel || `Pro ${daysAdded} ngày`;

  return (
    <div className="min-h-[100dvh] bg-[#EAE4D7] dark:bg-[#141210] flex items-center justify-center p-4 text-[#5D5147] dark:text-[#a89b8d] transition-colors">
      <div className="w-full max-w-md">
        {status === "loading" && (
          <div className="text-center space-y-4">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-[#F2EDE2] dark:bg-[#201b18] border border-[#D4C9B6] dark:border-[#3a3128]">
              <Loader2 className="w-8 h-8 text-[#9C7440] dark:text-[#c3a47b] animate-spin" />
            </div>
            <h2 className="text-xl font-serif font-semibold text-[#2E2620] dark:text-[#f5ede3]">
              Đang xác nhận giao dịch...
            </h2>
            <p className="text-sm text-[#6B5E53] dark:text-[#75695e]">Vui lòng chờ trong giây lát</p>
          </div>
        )}

        {status === "success" && (
          <div className="bg-[#F2EDE2] dark:bg-[#201b18] border border-[#D4C9B6] dark:border-[#3a3128] rounded-2xl p-8 text-center space-y-6 shadow-2xl">
            {/* Icon */}
            <div className="relative inline-flex">
              <div className="w-20 h-20 rounded-full bg-[#9C7440]/15 dark:bg-[#c3a47b]/15 border border-[#9C7440]/40 dark:border-[#c3a47b]/40 flex items-center justify-center">
                <CheckCircle className="w-10 h-10 text-[#9C7440] dark:text-[#c3a47b]" />
              </div>
              <div className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-[#9C7440] dark:bg-[#c3a47b] flex items-center justify-center shadow">
                <Crown className="w-4 h-4 text-[#FAF6EE] dark:text-[#161311]" />
              </div>
            </div>

            {/* Title */}
            <div>
              <h1 className="text-2xl font-serif font-bold text-[#2E2620] dark:text-[#f5ede3] mb-1">
                {isRenewal ? "Gia hạn VIP thành công!" : "Nâng cấp thành công!"}
              </h1>
              <p className="text-[#5D5147] dark:text-[#a89b8d] text-sm">
                {isRenewal ? (
                  <>
                    Thời hạn đặc quyền VIP đã được cộng dồn thêm{" "}
                    <span className="text-[#855D2B] dark:text-[#e8cca4] font-semibold">
                      {daysAdded} ngày
                    </span>
                    .
                  </>
                ) : (
                  <>
                    Tài khoản của bạn đã được nâng lên hạng{" "}
                    <span className="text-[#855D2B] dark:text-[#e8cca4] font-semibold">VIP</span>
                  </>
                )}
              </p>
            </div>

            {/* Details */}
            <div className="bg-[#EAE4D7] dark:bg-[#181513] border border-[#D4C9B6] dark:border-[#3a3128] rounded-xl p-4 space-y-3 text-left">
              <div className="flex justify-between gap-2 text-sm">
                <span className="text-[#6B5E53] dark:text-[#75695e]">Mã đơn hàng</span>
                <span className="text-[#2E2620] dark:text-[#f5ede3] font-mono text-xs break-all text-right">
                  {orderId}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-sm">
                <span className="text-[#6B5E53] dark:text-[#75695e]">Gói</span>
                <span className="text-[#2E2620] dark:text-[#f5ede3] font-medium">
                  {resolvedPackageLabel}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-sm">
                <span className="text-[#6B5E53] dark:text-[#75695e]">Số tiền</span>
                <span className="text-[#2E2620] dark:text-[#f5ede3] font-mono font-semibold">
                  {formattedAmount}
                </span>
              </div>
              {proExpiresAt && (
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-[#6B5E53] dark:text-[#75695e]">Hết hạn</span>
                  <span className="text-[#855D2B] dark:text-[#c3a47b] font-medium">
                    {formatDate(proExpiresAt)}
                  </span>
                </div>
              )}
            </div>

            {/* Benefits */}
            <div className="bg-gradient-to-r from-[#9C7440]/15 to-[#F2EDE2] dark:from-[#c3a47b]/15 dark:to-[#201b18] border border-[#9C7440]/30 dark:border-[#c3a47b]/30 rounded-xl p-4 text-left space-y-2">
              <p className="text-xs font-semibold text-[#855D2B] dark:text-[#e8cca4] uppercase tracking-wider mb-3">
                Quyền lợi đã mở khóa
              </p>
              {["Chép lời cuộc họp (Live Transcription)", "Huy hiệu VIP trong phòng học", "Ưu tiên hỗ trợ"].map(
                (benefit) => (
                  <div key={benefit} className="flex items-center gap-2 text-sm text-[#3E3228] dark:text-[#d8c8b4]">
                    <CheckCircle className="w-4 h-4 text-[#9C7440] dark:text-[#c3a47b] flex-shrink-0" />
                    {benefit}
                  </div>
                )
              )}
            </div>

            <button
              type="button"
              onClick={() => router.push("/dashboard")}
              className="w-full py-3 rounded-xl bg-[#9C7440] hover:bg-[#855D2B] text-[#FAF6EE] dark:bg-[#c3a47b] dark:hover:bg-[#d6b88f] dark:text-[#161311] font-semibold text-sm transition-colors shadow-md cursor-pointer"
            >
              Vào Dashboard
            </button>
          </div>
        )}

        {(status === "failed" || status === "invalid") && (
          <div className="bg-[#F2EDE2] dark:bg-[#201b18] border border-[#D4C9B6] dark:border-[#3a3128] rounded-2xl p-8 text-center space-y-6 shadow-2xl">
            <div className="w-20 h-20 rounded-full bg-rose-500/15 dark:bg-[#8b2626]/20 border border-rose-500/35 dark:border-[#8b2626]/40 flex items-center justify-center mx-auto">
              <XCircle className="w-10 h-10 text-rose-600 dark:text-rose-400" />
            </div>

            <div>
              <h1 className="text-2xl font-serif font-bold text-[#2E2620] dark:text-[#f5ede3] mb-1">
                Thanh toán thất bại
              </h1>
              <p className="text-[#5D5147] dark:text-[#a89b8d] text-sm">
                {status === "invalid"
                  ? "Liên kết không hợp lệ hoặc đã hết hạn."
                  : "Giao dịch không thành công. Bạn chưa bị trừ tiền."}
              </p>
            </div>

            {orderId && (
              <div className="bg-[#EAE4D7] dark:bg-[#181513] border border-[#D4C9B6] dark:border-[#3a3128] rounded-xl p-4">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-[#6B5E53] dark:text-[#75695e]">Mã đơn hàng</span>
                  <span className="text-[#2E2620] dark:text-[#f5ede3] font-mono text-xs break-all text-right">
                    {orderId}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => router.push("/dashboard")}
                className="w-full py-3 rounded-xl border border-[#D4C9B6] dark:border-[#3a3128] bg-[#EAE4D7] hover:bg-[#E3DCCD] dark:bg-[#181513] dark:hover:bg-[#26201c] text-[#2E2620] dark:text-[#f5ede3] font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Về Dashboard
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PaymentResultPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-[#EAE4D7] dark:bg-[#141210] flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-[#9C7440] dark:text-[#c3a47b] animate-spin" />
        </div>
      }
    >
      <PaymentResultContent />
    </Suspense>
  );
}
