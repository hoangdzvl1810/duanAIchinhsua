import React, { useEffect, useState } from 'react';

type Session = { user: { name: string; mustChangePassword: boolean; canReadOrders: boolean } | null; csrf: string };
type Order = { id: number; code: string; service_type: string; status: string; created_at: string; due_date?: string };
const base = '/ops-ui';
const detail = location.pathname.match(/^\/ops-ui\/orders\/(\d+)$/)?.[1];
const requestedPage = new URLSearchParams(location.search).get('page') || '1';
const page = /^[1-9]\d{0,5}$/.test(requestedPage) ? Number(requestedPage) : 1;
const labels: Record<string, string> = {
  TRANSPORT: 'Vận tải', RENTAL: 'Thuê xe', WAREHOUSE: 'Kho',
  CONFIRMED: 'Đã xác nhận', IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy',
};

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...options.headers } });
  const body = await response.json().catch(() => null);
  if (response.status === 401 && !url.endsWith('/login')) {
    location.assign(base);
    throw new Error('Phiên đã hết hạn. Vui lòng đăng nhập lại.');
  }
  if (!response.ok || !body) throw new Error(body?.error?.message || 'Không đọc được dữ liệu từ máy chủ.');
  return body as T;
}

export function LiveOrders() {
  const [session, setSession] = useState<Session | null>(null);
  const [rows, setRows] = useState<Order[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    async function load() {
      const current = await request<Session>('/api/ops/session', options);
      if (controller.signal.aborted) return;
      setSession(current);
      if (current.user?.mustChangePassword || !current.user?.canReadOrders) return;
      if (detail) {
        const data = await request<{ order: Order }>(`/api/ops/orders/${detail}`, options);
        setRows([data.order]);
      } else {
        const data = await request<{ orders: Order[]; hasMore: boolean }>(`/api/ops/orders?page=${page}`, options);
        setRows(data.orders);
        setMore(data.hasMore);
      }
    }
    load().catch((err) => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, []);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const result = await request<{ mustChangePassword: boolean }>('/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: fields.get('username'), password: fields.get('password'), _csrf: session.csrf }),
      });
      location.assign(result.mustChangePassword ? '/auth/change-password?next=%2Fops-ui%2Forders' : detail ? location.pathname : base + '/orders');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng nhập thất bại.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-4xl space-y-5 p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Đơn hàng vận hành</h1>
      <a className="underline" href="/app">Mở bản vận hành EJS</a>
    </header>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {!session && !error && <p>Đang kiểm tra phiên…</p>}
    {session && !session.user && <form className="grid max-w-sm gap-3" onSubmit={login}>
      <label>Tên đăng nhập<input className="block w-full rounded border p-2" name="username" autoComplete="username" required /></label>
      <label>Mật khẩu<input className="block w-full rounded border p-2" name="password" type="password" autoComplete="current-password" required /></label>
      <button className="rounded bg-slate-900 px-4 py-2 text-white" disabled={busy}>Đăng nhập</button>
    </form>}
    {session?.user && <>
      <div className="flex items-center justify-between">
        <p>Xin chào, {session.user.name}</p>
        <form action="/auth/logout" method="post"><input type="hidden" name="_csrf" value={session.csrf} /><button className="underline">Đăng xuất</button></form>
      </div>
      {session.user.mustChangePassword
        ? <a className="underline" href="/auth/change-password?next=%2Fops-ui%2Forders">Đổi mật khẩu để tiếp tục</a>
        : !session.user.canReadOrders
          ? <p>Tài khoản này không có quyền xem đơn hàng.</p>
          : !rows && !error ? <p>Đang tải đơn hàng…</p> : null}
    </>}
    {rows && <>
      {detail && <a className="underline" href={base + '/orders'}>← Danh sách đơn</a>}
      {!rows.length && <p>Không có đơn hàng ở trang này.</p>}
      <ul className="space-y-3">{rows.map((row) => <li className="rounded border p-4" key={row.id}>
        <a className="font-semibold underline" href={`${base}/orders/${row.id}`}>{row.code}</a>
        <p>{labels[row.service_type] ?? row.service_type} · {labels[row.status] ?? row.status}</p>
        <p>Ngày tạo: {new Date(row.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
        {row.due_date && <p>Hạn thanh toán: {row.due_date}</p>}
      </li>)}</ul>
      {!detail && <nav className="flex gap-4" aria-label="Phân trang">
        {page > 1 && <a className="underline" href={`${base}/orders?page=${page - 1}`}>Trang trước</a>}
        {more && <a className="underline" href={`${base}/orders?page=${page + 1}`}>Trang sau</a>}
      </nav>}
    </>}
  </main>;
}
