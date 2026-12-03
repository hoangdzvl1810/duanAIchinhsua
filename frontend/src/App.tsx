import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppStoreProvider } from './hooks/useAppStore';
import { ToastContainer } from './components/ui/ToastContainer';
import { PublicLayout } from './components/layout/PublicLayout';
import { InternalLayout } from './components/layout/InternalLayout';

// Cổng công khai (GST)
import { HomePage } from './pages/public/HomePage';
import { AboutPage } from './pages/public/AboutPage';
import {
  ContactAndFaqPage,
  ServicesCatalogPage,
} from './pages/public/ServicesAndContactPage';
import { RequestFormPage } from './pages/public/RequestFormPage';
import { RequestSuccessPage } from './pages/public/RequestSuccessPage';
import { LookupPage } from './pages/public/LookupPage';

// Đăng nhập & Tổng quan
import { LoginPage } from './pages/auth/LoginPage';
import { DashboardPage } from './pages/dashboard/DashboardPage';

// Kinh doanh & Đơn dịch vụ (SAL, MGR)
import { CustomersPage } from './pages/sales/CustomersPage';
import { RequestsPage } from './pages/sales/RequestsPage';
import { QuotesPage } from './pages/sales/QuotesPage';
import { OrdersPage } from './pages/sales/OrdersPage';

// Điều phối Vận tải & Thuê xe (DSP)
import { FleetPage } from './pages/dispatch/FleetPage';
import { DispatchPage } from './pages/dispatch/DispatchPage';
import { RentalsPage } from './pages/dispatch/RentalsPage';

// Kho trung chuyển (WHS, MGR)
import { WarehousePage } from './pages/warehouse/WarehousePage';

// Theo dõi thanh toán (FIN, SAL, MGR)
import { FinancePage } from './pages/finance/FinancePage';

// Quản trị hệ thống & Kiểm toán (ADM, MGR)
import { CmsPage } from './pages/admin/CmsPage';
import { CatalogPage, UsersPage } from './pages/admin/UsersAndCatalogPage';
import { AuditLogPage } from './pages/admin/AuditLogPage';

export const App: React.FC = () => {
  return (
    <AppStoreProvider>
      <BrowserRouter>
        <Routes>
          {/* Cổng Website Công khai (GST) */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/gioi-thieu" element={<AboutPage />} />
            <Route path="/dich-vu" element={<ServicesCatalogPage />} />
            <Route path="/yeu-cau" element={<RequestFormPage />} />
            <Route path="/yeu-cau/xac-nhan" element={<RequestSuccessPage />} />
            <Route path="/tra-cuu" element={<LookupPage />} />
            <Route path="/lien-he" element={<ContactAndFaqPage />} />
          </Route>

          {/* Đăng nhập nội bộ */}
          <Route path="/login" element={<LoginPage />} />

          {/* Hệ thống Điều hành Nội bộ Đa vai trò (TMS Console) */}
          <Route path="/app" element={<InternalLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="requests" element={<RequestsPage />} />
            <Route path="quotes" element={<QuotesPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="fleet" element={<FleetPage />} />
            <Route path="dispatch" element={<DispatchPage />} />
            <Route path="rentals" element={<RentalsPage />} />
            <Route path="warehouse" element={<WarehousePage />} />
            <Route path="finance" element={<FinancePage />} />
            <Route path="cms" element={<CmsPage />} />
            <Route path="admin/users" element={<UsersPage />} />
            <Route path="admin/catalog" element={<CatalogPage />} />
            <Route path="admin/audit" element={<AuditLogPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ToastContainer />
      </BrowserRouter>
    </AppStoreProvider>
  );
};
export default App;
