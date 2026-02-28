import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { LoginModal } from "./login-modal";
import { LogIn, LogOut, User, Shield } from "lucide-react";

export function Header() {
  const { user, logout } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto max-w-6xl flex items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center h-9 w-9 rounded-md bg-primary text-primary-foreground">
              <Shield className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <h1 className="text-base font-semibold leading-tight">SEMUS</h1>
              <span className="text-xs text-muted-foreground leading-tight">
                Plano Municipal de Saúde
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {user ? (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <User className="h-4 w-4" />
                  <span data-testid="text-username">{user.username}</span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => logout()}
                  data-testid="button-logout"
                >
                  <LogOut className="h-4 w-4 mr-1" />
                  Sair
                </Button>
              </div>
            ) : (
              <Button
                variant="default"
                size="sm"
                onClick={() => setLoginOpen(true)}
                data-testid="button-login"
              >
                <LogIn className="h-4 w-4 mr-1" />
                Entrar
              </Button>
            )}
          </div>
        </div>
      </header>
      <LoginModal open={loginOpen} onOpenChange={setLoginOpen} />
    </>
  );
}
