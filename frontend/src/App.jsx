import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import PublicLayout from './layouts/PublicLayout.jsx';
import DashboardLayout, { ProtectedRole } from './layouts/DashboardLayout.jsx';
import AdminAccounts from './pages/AdminAccounts.jsx';
import AdminFeedback from './pages/AdminFeedback.jsx';
import AdminCatalog from './pages/AdminCatalog.jsx';
import LocationQr from './pages/LocationQr.jsx';
import AuthPage, { QrRestrictedPage } from './pages/AuthPages.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordRecovery.jsx';
import Dashboard from './pages/Dashboard.jsx';
import StudentProfile from './pages/StudentProfile.jsx';
import StudentNotifications from './pages/StudentNotifications.jsx';
import ComplaintForm from './pages/ComplaintForm.jsx';
import { ComplaintsPage, ComplaintDetailsPage } from './pages/Complaints.jsx';
import { AboutPage, HomePage, MessagePage } from './pages/PublicPages.jsx';

export default function App() {
  return <BrowserRouter>
    <AuthProvider>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="login" element={<AuthPage key="login" />} />
          <Route path="register" element={<AuthPage key="register" register />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="unauthorized" element={<MessagePage unavailable />} />
          <Route path="qr-restricted" element={<QrRestrictedPage />} />
          <Route path="*" element={<MessagePage />} />
        </Route>
        {['student', 'staff', 'admin'].map((role) => (
          <Route key={role} element={<ProtectedRole role={role} />}>
            {role === 'student' && <Route element={<DashboardLayout key="report" />}>
              <Route path="report" element={<ComplaintForm />} />
            </Route>}
            <Route path={role} element={<DashboardLayout key={role} />}>
              <Route index element={<Dashboard role={role} />} />
              <Route path="complaints" element={<ComplaintsPage />} />
              <Route path="complaints/:id" element={<ComplaintDetailsPage />} />
              {role !== 'staff' && <Route path="complaints/:id/edit" element={<ComplaintForm editing />} />}
              {role === 'student' && <>
                <Route path="profile" element={<StudentProfile />} />
                <Route path="notifications" element={<StudentNotifications />} />
              </>}
              {role === 'admin' && <>
                <Route path="students" element={<AdminAccounts key="students" />} />
                <Route path="staff" element={<AdminAccounts key="staff" staff />} />
                <Route path="feedback" element={<AdminFeedback />} />
                <Route path="categories" element={<AdminCatalog key="categories" />} />
                <Route path="locations" element={<AdminCatalog key="locations" location />} />
                <Route path="locations/:id/qr" element={<LocationQr />} />
              </>}
            </Route>
          </Route>
        ))}
      </Routes>
    </AuthProvider>
  </BrowserRouter>;
}
