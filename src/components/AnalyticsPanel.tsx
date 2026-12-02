import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { formatINR, ORDER_STATUS_META, type Order, type OrderStatus } from '../types.ts';

interface AnalyticsPanelProps {
  orders: Order[];
}

type DateRangeKey = 'today' | '7d' | '30d' | 'year' | 'all';
type GroupByKey = 'daily' | 'monthly' | 'yearly';

function toIstDateParts(iso: string): { year: string; month: string; day: string; dateKey: string } {
  const d = new Date(iso);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dateKey = fmt.format(d); // YYYY-MM-DD
  const [year, month, day] = dateKey.split('-');
  return { year, month, day, dateKey };
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({ orders }) => {
  const [range, setRange] = useState<DateRangeKey>('30d');
  const [groupBy, setGroupBy] = useState<GroupByKey>('daily');
  const [metric, setMetric] = useState<'value' | 'count'>('value');

  const filteredOrders = useMemo(() => {
    const now = new Date();
    const todayIst = toIstDateParts(now.toISOString());

    return orders.filter((ord) => {
      if (range === 'all') return true;
      const ordDate = new Date(ord.created_at);
      const diffMs = now.getTime() - ordDate.getTime();
      if (range === 'today') {
        return toIstDateParts(ord.created_at).dateKey === todayIst.dateKey;
      }
      if (range === '7d') {
        return diffMs <= 7 * 24 * 60 * 60 * 1000;
      }
      if (range === '30d') {
        return diffMs <= 30 * 24 * 60 * 60 * 1000;
      }
      if (range === 'year') {
        return toIstDateParts(ord.created_at).year === todayIst.year;
      }
      return true;
    });
  }, [orders, range]);

  const summary = useMemo(() => {
    const nonRejected = filteredOrders.filter(
      (o) => o.status !== 'rejected' && o.status !== 'cancelled'
    );
    const completed = filteredOrders.filter((o) => o.status === 'completed');
    const totalValue = nonRejected.reduce((sum, o) => sum + Number(o.total_amount), 0);
    const avgValue = nonRejected.length > 0 ? totalValue / nonRejected.length : 0;

    return {
      totalOrders: filteredOrders.length,
      validOrders: nonRejected.length,
      completedOrders: completed.length,
      totalValue,
      avgValue,
    };
  }, [filteredOrders]);

  const seriesData = useMemo(() => {
    const buckets = new Map<string, { label: string; orderCount: number; orderValue: number }>();

    const valid = filteredOrders.filter(
      (o) => o.status !== 'rejected' && o.status !== 'cancelled'
    );

    for (const ord of valid) {
      const parts = toIstDateParts(ord.created_at);
      let key = parts.dateKey;
      let label = `${parts.day}/${parts.month}`;
      if (groupBy === 'monthly') {
        key = `${parts.year}-${parts.month}`;
        const dt = new Date(`${parts.year}-${parts.month}-01T00:00:00Z`);
        label = dt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      } else if (groupBy === 'yearly') {
        key = parts.year;
        label = parts.year;
      }
      const existing = buckets.get(key) ?? { label, orderCount: 0, orderValue: 0 };
      existing.orderCount += 1;
      existing.orderValue += Number(ord.total_amount);
      buckets.set(key, existing);
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => ({
        ...val,
        orderValue: Math.round(val.orderValue * 100) / 100,
      }));
  }, [filteredOrders, groupBy]);

  const statusBreakdown = useMemo(() => {
    const counts = new Map<OrderStatus, number>();
    for (const o of filteredOrders) {
      counts.set(o.status, (counts.get(o.status) ?? 0) + 1);
    }
    return (Object.keys(ORDER_STATUS_META) as OrderStatus[])
      .map((status) => ({
        status,
        label: ORDER_STATUS_META[status].label,
        tone: ORDER_STATUS_META[status].tone,
        count: counts.get(status) ?? 0,
      }))
      .filter((r) => r.count > 0);
  }, [filteredOrders]);

  const topDishes = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; value: number }>();
    for (const ord of filteredOrders) {
      if (ord.status === 'rejected' || ord.status === 'cancelled') continue;
      for (const item of ord.order_items ?? []) {
        const key = item.item_name_snapshot;
        const prev = map.get(key) ?? { name: key, qty: 0, value: 0 };
        prev.qty += Number(item.quantity);
        prev.value += Number(item.line_total);
        map.set(key, prev);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 10);
  }, [filteredOrders]);

  return (
    <div className="space-y-6">
      {/* Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-stone-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'today', label: 'Today' },
              { key: '7d', label: 'Last 7 Days' },
              { key: '30d', label: 'Last 30 Days' },
              { key: 'year', label: 'This Year' },
              { key: 'all', label: 'All Time' },
            ] as const
          ).map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                range === r.key
                  ? 'bg-[#2E1638] text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 overflow-hidden bg-stone-50">
            {(['daily', 'monthly', 'yearly'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupBy(g)}
                className={`px-2.5 py-1.5 text-xs font-semibold capitalize ${
                  groupBy === g ? 'bg-white text-[#2E1638] shadow-xs' : 'text-stone-600'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-stone-200 overflow-hidden bg-stone-50">
            <button
              type="button"
              onClick={() => setMetric('value')}
              className={`px-2.5 py-1.5 text-xs font-semibold ${
                metric === 'value' ? 'bg-white text-[#15803D] shadow-xs' : 'text-stone-600'
              }`}
            >
              Order Value (₹)
            </button>
            <button
              type="button"
              onClick={() => setMetric('count')}
              className={`px-2.5 py-1.5 text-xs font-semibold ${
                metric === 'count' ? 'bg-white text-[#15803D] shadow-xs' : 'text-stone-600'
              }`}
            >
              Order Count
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-stone-500">Total Orders</p>
          <p className="font-display text-2xl font-bold text-[#2E1638] tabular-nums">
            {summary.totalOrders}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-stone-500">Completed Orders</p>
          <p className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
            {summary.completedOrders}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-stone-500">Total Order Value</p>
          <p className="font-display text-2xl font-bold text-[#2E1638] tabular-nums">
            {formatINR(summary.totalValue)}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-stone-500">Average Order Value</p>
          <p className="font-display text-2xl font-bold text-[#2E1638] tabular-nums">
            {formatINR(summary.avgValue)}
          </p>
        </div>
      </div>

      {/* Interactive Recharts Chart */}
      <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-stone-900">
            {metric === 'value' ? 'Order Value Over Time (₹)' : 'Orders Placed Over Time'}
          </h3>
          <span className="text-xs text-stone-500 capitalize">{groupBy} view · IST</span>
        </div>

        {seriesData.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-stone-500">
            <BarChart3 className="w-7 h-7 mx-auto text-stone-400" />
            <p className="text-sm">No recorded orders in the selected time period yet.</p>
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={seriesData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#57534E' }} />
                <YAxis
                  tick={{ fontSize: 12, fill: '#57534E' }}
                  allowDecimals={false}
                  tickFormatter={(v) => (metric === 'value' ? `₹${v}` : String(v))}
                />
                <Tooltip
                  formatter={(value) => {
                    const numVal = Number(Array.isArray(value) ? value[0] : (value ?? 0));
                    return metric === 'value'
                      ? [formatINR(numVal), 'Order Value']
                      : [numVal, 'Orders'];
                  }}
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: '#E7E5E4',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey={metric === 'value' ? 'orderValue' : 'orderCount'}
                  fill={metric === 'value' ? '#15803D' : '#2E1638'}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={44}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Bottom Split: Top Popular Dishes + Status Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
          <h3 className="font-semibold text-stone-900">Top Popular Dishes</h3>
          {topDishes.length === 0 ? (
            <p className="text-sm text-stone-500 py-6 text-center">
              Dish popularity will appear automatically once orders are placed.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                    <th className="pb-2 font-medium">Dish</th>
                    <th className="pb-2 font-medium text-right">Qty Sold</th>
                    <th className="pb-2 font-medium text-right">Order Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {topDishes.map((dish) => (
                    <tr key={dish.name}>
                      <td className="py-2.5 font-medium text-stone-800">{dish.name}</td>
                      <td className="py-2.5 text-right tabular-nums text-stone-700">{dish.qty}</td>
                      <td className="py-2.5 text-right tabular-nums font-semibold text-[#2E1638]">
                        {formatINR(dish.value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
          <h3 className="font-semibold text-stone-900">Order Status Breakdown</h3>
          {statusBreakdown.length === 0 ? (
            <p className="text-sm text-stone-500 py-6 text-center">No orders in this range.</p>
          ) : (
            <div className="space-y-2.5">
              {statusBreakdown.map((row) => {
                const pct =
                  filteredOrders.length > 0
                    ? Math.round((row.count / filteredOrders.length) * 100)
                    : 0;
                return (
                  <div key={row.status} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-800">{row.label}</span>
                      <span className="text-stone-600 tabular-nums">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <svg
                      className="w-full h-2 rounded-full overflow-hidden block"
                      viewBox="0 0 100 8"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <rect x="0" y="0" width="100" height="8" rx="4" fill="#F5F5F4" />
                      <rect x="0" y="0" width={pct} height="8" rx="4" fill="#15803D" />
                    </svg>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
