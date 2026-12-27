import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { AuthProvider } from "./contexts/AuthContext";
import MainLayout from "./components/layout/MainLayout";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import ProductDetail from "./pages/ProductDetail";
import Chat from "./pages/Chat";
import Sales from "./pages/Sales";
import Settings from "./pages/Settings";
import Users from "./pages/Users";
import UserDetail from "./pages/UserDetail";
import Reports from "./pages/Reports";
import Auth from "./pages/Auth";
import Register from "./pages/Register";
import PendingApproval from "./pages/PendingApproval";
import ApiDocs from "./pages/ApiDocs";
import PublicApiDocs from "./pages/PublicApiDocs";
import DatabaseNomenclature from "./pages/DatabaseNomenclature";
import Customers from "./pages/Customers";
import Offers from "./pages/Offers";
import StoreSettings from "./pages/StoreSettings";
import PendingOrders from "./pages/PendingOrders";
import SellerMonitor from "./pages/SellerMonitor";
import ImportarLeads from "./pages/ImportarLeads";
import Influencers from "./pages/Influencers";
import NotFound from "./pages/NotFound";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsOfService from "./pages/TermsOfService";
import DataDeletion from "./pages/DataDeletion";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <TooltipProvider>
        <AuthProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <Routes>
              <Route path="/auth" element={<Auth />} />
              <Route path="/register" element={<Register />} />
              <Route path="/pending-approval" element={<PendingApproval />} />
              <Route path="/docs" element={<PublicApiDocs />} />
              <Route path="/nomenclatura" element={<DatabaseNomenclature />} />
              <Route path="/privacidade" element={<PrivacyPolicy />} />
              <Route path="/termos-de-servico" element={<TermsOfService />} />
              <Route path="/exclusao-de-dados" element={<DataDeletion />} />

              <Route element={<ProtectedRoute />}>
                <Route element={<MainLayout />}>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/products" element={<Products />} />
                  <Route path="/products/:id" element={<ProductDetail />} />
                  <Route path="/chat" element={<Chat />} />
                  <Route path="/sales" element={<Sales />} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/users" element={<Users />} />
                  <Route path="/users/:id" element={<UserDetail />} />
                  <Route path="/api-docs" element={<ApiDocs />} />
                  <Route path="/db-nomenclature" element={<DatabaseNomenclature />} />
                  <Route path="/customers" element={<Customers />} />
                  <Route path="/offers" element={<Offers />} />
                  <Route path="/store-settings" element={<StoreSettings />} />
                  <Route path="/seller-monitor" element={<SellerMonitor />} />
                  <Route path="/pedidos/pendentes" element={<PendingOrders />} />
                  <Route path="/importar-leads" element={<ImportarLeads />} />
                  <Route path="/influencers" element={<Influencers />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
