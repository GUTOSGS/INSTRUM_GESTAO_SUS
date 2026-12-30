import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/lib/auth";
import { Header } from "@/components/header";
import Home from "@/pages/home";
import ObjectivePage from "@/pages/objective";
import ConferenciaPage from "@/pages/conferencia";
import DashboardPage from "@/pages/dashboard";
import FinanceiroPage from "@/pages/financeiro";
import ApresentacaoPage from "@/pages/apresentacao";
import NotFound from "@/pages/not-found";

// PAS de qualquer ano cadastrado: /pas-<ano>/objective/<id>[/conferencia].
const PAS_OBJECTIVE_ROUTE = new RegExp("^/pas-(?<year>\\d{4})/objective/(?<id>\\d+)/?$");
const PAS_CONFERENCIA_ROUTE = new RegExp("^/pas-(?<year>\\d{4})/objective/(?<id>\\d+)/conferencia/?$");

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/painel" component={DashboardPage} />
      <Route path="/financeiro" component={FinanceiroPage} />
      <Route path="/apresentacao" component={ApresentacaoPage} />
      <Route path="/objective/:id" component={ObjectivePage} />
      <Route path="/objective/:id/conferencia" component={ConferenciaPage} />
      <Route path={PAS_OBJECTIVE_ROUTE} component={ObjectivePage} />
      <Route path={PAS_CONFERENCIA_ROUTE} component={ConferenciaPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <div className="min-h-screen bg-background">
            <Header />
            <main>
              <Router />
            </main>
          </div>
        </AuthProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
