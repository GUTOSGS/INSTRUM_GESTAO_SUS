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
import NotFound from "@/pages/not-found";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/objective/:id" component={ObjectivePage} />
      <Route path="/objective/:id/conferencia" component={ConferenciaPage} />
      <Route path="/pas-2027/objective/:id" component={ObjectivePage} />
      <Route path="/pas-2027/objective/:id/conferencia" component={ConferenciaPage} />
      <Route path="/pas-2026/objective/:id" component={ObjectivePage} />
      <Route path="/pas-2026/objective/:id/conferencia" component={ConferenciaPage} />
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
