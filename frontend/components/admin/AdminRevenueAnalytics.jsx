"use client";

import { useState, useEffect, useCallback } from "react";
import { Calendar, TrendingUp, BarChart3, RotateCw, Loader2, Tag } from "lucide-react";
import { adminApi } from "@/lib/api";

function getVnTodayStr() {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, "0");
  const d = String(vn.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getVnOffsetStr(daysAgo) {
  const vn = new Date(Date.now() + 7 * 3600 * 1000 - daysAgo * 86400000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, "0");
  const d = String(vn.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getVnWeekStartStr() {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const diffToMonday = (vn.getUTCDay() + 6) % 7;
  return getVnOffsetStr(diffToMonday);
}

export function AdminRevenueAnalytics() {
  const [startDate, setStartDate] = useState(() => getVnOffsetStr(29));
  const [endDate, setEndDate] = useState(() => getVnTodayStr());
  const [activePreset, setActivePreset] = useState("30d");
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const fetchAnalytics = useCallback(async (from, to) => {
    setLoading(true);
    try {
      const res = await adminApi.getRevenueAnalytics({
        startDate: from,
        endDate: to,
      });
      if (res?.data) {
        setAnalytics(res.data);
      }
    } catch (err) {
      console.warn("Lỗi tải thống kê doanh thu theo lịch:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalytics(startDate, endDate);
  }, [fetchAnalytics, startDate, endDate]);

  const applyPreset = (presetId) => {
    const today = getVnTodayStr();
    const [y, m] = today.split("-");
    setActivePreset(presetId);
    if (presetId === "today") {
      setStartDate(today);
      setEndDate(today);
    } else if (presetId === "week") {
      setStartDate(getVnWeekStartStr());
      setEndDate(today);
    } else if (presetId === "30d") {
      setStartDate(getVnOffsetStr(29));
      setEndDate(today);
    } else if (presetId === "month") {
      setStartDate(`${y}-${m}-01`);
      setEndDate(today);
    } else if (presetId === "year") {
      setStartDate(`${y}-01-01`);
      setEndDate(today);
    }
  };

  const formatVnd = (amount) =>
    new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
    }).format(amount || 0);

  const summary = analytics?.summary || {
    today: { total: 0, count: 0 },
    month: { total: 0, count: 0 },
    year: { total: 0, count: 0 },
    range: { total: 0, count: 0 },
  };
  const series = Array.isArray(analytics?.series) ? analytics.series : [];
  const maxVal = Math.max(1, ...series.map((s) => s.total || 0));
  const pkgBreakdown = Array.isArray(analytics?.packageBreakdown)
    ? analytics.packageBreakdown
    : [];

  return (
    <div className="rounded-2xl border border-amber-200/60 dark:border-[#c3a47b]/25 bg-white/85 dark:bg-[#201b18]/80 backdrop-blur-md p-4 sm:p-5 shadow-sm space-y-5">
      {/* Header & Bộ chọn Lịch / Preset */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-amber-200/60 dark:border-[#3a3128] pb-4">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-serif font-semibold text-[#2D241E] dark:text-[#f5ede3]">
              Thống kê Doanh thu VNPay VIP theo Lịch
            </h3>
            <p className="text-xs text-stone-600 dark:text-[#a89b8d]">
              Tổng hợp theo múi giờ Việt Nam (GMT+7), hỗ trợ chọn khoảng ngày tùy chỉnh
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-amber-50/70 dark:bg-[#161311] border border-amber-200/70 dark:border-[#3a3128] text-[11px]">
            {[
              { id: "today", label: "Hôm nay" },
              { id: "week", label: "Tuần này" },
              { id: "30d", label: "30 ngày" },
              { id: "month", label: "Tháng này" },
              { id: "year", label: "Năm nay" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                  activePreset === p.id
                    ? "bg-amber-600 text-white dark:bg-[#c3a47b] dark:text-[#141210] shadow-sm"
                    : "text-stone-600 dark:text-[#a89b8d] hover:text-[#2D241E] dark:hover:text-[#f5ede3]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Calendar className="h-3.5 w-3.5 text-amber-700 dark:text-[#c3a47b] shrink-0" />
            <input
              type="date"
              value={startDate}
              max={endDate}
              onChange={(e) => {
                setActivePreset("custom");
                if (e.target.value) setStartDate(e.target.value);
              }}
              className="h-8 rounded-lg border border-amber-200/80 dark:border-[#3a3128] bg-white dark:bg-[#161311] px-2 text-xs text-[#2D241E] dark:text-[#f5ede3] font-mono"
            />
            <span className="text-stone-400">→</span>
            <input
              type="date"
              value={endDate}
              min={startDate}
              max={getVnTodayStr()}
              onChange={(e) => {
                setActivePreset("custom");
                if (e.target.value) setEndDate(e.target.value);
              }}
              className="h-8 rounded-lg border border-amber-200/80 dark:border-[#3a3128] bg-white dark:bg-[#161311] px-2 text-xs text-[#2D241E] dark:text-[#f5ede3] font-mono"
            />
            <button
              type="button"
              onClick={() => fetchAnalytics(startDate, endDate)}
              disabled={loading}
              className="h-8 px-2.5 rounded-lg border border-amber-200/80 dark:border-[#3a3128] bg-amber-50/60 dark:bg-[#181513] text-[#2D241E] dark:text-[#e8cca4] hover:bg-amber-100 dark:hover:bg-[#25201c] transition cursor-pointer"
              title="Làm mới biểu đồ"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* 4 Mini KPI: Hôm nay / Tháng này / Năm nay / Khoảng chọn */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Hôm nay", data: summary.today },
          { label: "Tháng này", data: summary.month },
          { label: "Năm nay", data: summary.year },
          { label: "Trong khoảng chọn", data: summary.range, highlight: true },
        ].map((card) => (
          <div
            key={card.label}
            className={`rounded-xl border p-3 ${
              card.highlight
                ? "border-amber-400/70 dark:border-[#c3a47b]/50 bg-amber-50/70 dark:bg-[#c3a47b]/10"
                : "border-amber-200/60 dark:border-[#3a3128] bg-amber-50/30 dark:bg-[#161311]/70"
            }`}
          >
            <div className="flex items-center justify-between text-[11px] text-stone-600 dark:text-[#a89b8d]">
              <span>{card.label}</span>
              <TrendingUp className="h-3 w-3 text-amber-600 dark:text-[#c3a47b]" />
            </div>
            <div className="mt-1.5 font-serif text-base sm:text-lg font-bold text-[#2D241E] dark:text-[#f5ede3] truncate">
              {formatVnd(card.data?.total || 0)}
            </div>
            <div className="mt-0.5 text-[11px] font-mono text-stone-500 dark:text-[#75695e]">
              {card.data?.count || 0} đơn thành công
            </div>
          </div>
        ))}
      </div>

      {/* Biểu đồ cột doanh thu */}
      <div className="rounded-xl border border-amber-200/60 dark:border-[#3a3128] bg-amber-50/25 dark:bg-[#161311]/60 p-4">
        {loading ? (
          <div className="h-44 flex items-center justify-center gap-2 text-xs text-stone-500 dark:text-[#a89b8d]">
            <Loader2 className="h-4 w-4 animate-spin text-amber-600 dark:text-[#c3a47b]" />
            <span>Đang tổng hợp biểu đồ doanh thu...</span>
          </div>
        ) : series.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-xs text-stone-500 dark:text-[#75695e]">
            Không có dữ liệu trong khoảng thời gian đã chọn.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between mb-3 text-[11px] text-stone-500 dark:text-[#a89b8d]">
              <span>
                Đơn vị: {analytics?.granularity === "month" ? "Theo tháng" : "Theo ngày"} (
                {series.length} mốc)
              </span>
              {hoveredIdx !== null && series[hoveredIdx] ? (
                <span className="font-mono font-medium text-amber-800 dark:text-amber-300">
                  {series[hoveredIdx].label}: {formatVnd(series[hoveredIdx].total)} (
                  {series[hoveredIdx].count} đơn)
                </span>
              ) : (
                <span>Di chuột lên cột để xem chi tiết</span>
              )}
            </div>

            <div className="h-40 flex items-end gap-1 sm:gap-1.5 pt-4 border-b border-amber-200/70 dark:border-[#3a3128]">
              {series.map((item, idx) => {
                const heightPct =
                  item.total > 0 ? Math.max(8, Math.round((item.total / maxVal) * 100)) : 3;
                return (
                  <div
                    key={item.key}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="flex-1 min-w-[6px] h-full flex flex-col justify-end items-center group cursor-pointer"
                    title={`${item.label}: ${formatVnd(item.total)} (${item.count} đơn)`}
                  >
                    <div
                      className={`w-full rounded-t-md transition-all duration-200 ${
                        item.total > 0
                          ? "bg-gradient-to-t from-amber-600 to-amber-400 dark:from-[#c3a47b] dark:to-amber-300 group-hover:brightness-110"
                          : "bg-amber-200/40 dark:bg-[#2c251f]"
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-stone-500 dark:text-[#75695e]">
              <span>{series[0]?.label}</span>
              {series.length > 2 && <span>{series[Math.floor(series.length / 2)]?.label}</span>}
              <span>{series[series.length - 1]?.label}</span>
            </div>
          </>
        )}
      </div>

      {/* Phân bổ theo gói VIP */}
      {pkgBreakdown.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 text-stone-600 dark:text-[#a89b8d] font-medium">
            <Tag className="h-3.5 w-3.5 text-amber-600 dark:text-[#c3a47b]" />
            Theo gói VIP:
          </span>
          {pkgBreakdown.map((pkg) => (
            <span
              key={pkg.packageCode}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100/70 dark:bg-[#181513] border border-amber-200/80 dark:border-[#3a3128] text-[11px] font-mono text-[#2D241E] dark:text-[#e8cca4]"
            >
              <strong>{pkg.packageCode}</strong>: {formatVnd(pkg.total)} ({pkg.count} đơn)
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default AdminRevenueAnalytics;

