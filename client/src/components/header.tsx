import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LoginModal } from "./login-modal";
import { ChangePasswordModal } from "./change-password-modal";
import { FillGuide } from "./fill-guide";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { LogIn, LogOut, User, Shield, ShieldCheck, Menu, KeyRound, BarChart3, CircleHelp, Landmark } from "lucide-react";
import { pasYearFromPath } from "@/lib/pas-years";
import { ATTACHMENT_PARAM } from "@shared/files";

export function Header() {
  const { user, isLoading, logout, isAdmin, mustChangePassword } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const showGuide = Boolean(user) && user?.role !== "VIEWER";
  const [, navigate] = useLocation();
  const pasYear = pasYearFromPath(window.location.pathname);

  // Link de anexo vindo de um arquivo exportado: pede o login, se preciso, e abre o arquivo.
  useEffect(() => {
    const attachmentId = new URLSearchParams(window.location.search).get(ATTACHMENT_PARAM);
    if (isLoading || mustChangePassword || !attachmentId || !/^\d+$/.test(attachmentId)) return;
    if (!user) return setLoginOpen(true);
    window.history.replaceState(null, "", "/");
    window.location.assign(`/api/anexos/${attachmentId}`);
  }, [user, isLoading, mustChangePassword]);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
  };

  return (
    <>
      <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto max-w-6xl flex items-center justify-between gap-2 px-3 py-2 sm:px-4 sm:py-3">
          <div
            className="flex items-center gap-2 sm:gap-3 cursor-pointer min-w-0"
            onClick={() => navigate("/")}
            data-testid="link-home"
          >
            <div className="flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 rounded-md bg-primary text-primary-foreground shrink-0">
              <Shield className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="flex flex-col min-w-0">
              <h1 className="text-sm sm:text-base font-semibold leading-tight truncate">
                SEMUS
              </h1>
              <span className="text-[10px] sm:text-xs text-muted-foreground leading-tight truncate">
                {pasYear ? `PAS ${pasYear}` : "Ciclos de planejamento"}
              </span>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate("/painel")} data-testid="link-dashboard">
              <BarChart3 className="h-4 w-4 mr-1" />
              Painel
            </Button>
            <Button variant="ghost" size="sm" onClick={() => navigate("/financeiro")} data-testid="link-financeiro">
              <Landmark className="h-4 w-4 mr-1" />
              Financeiro
            </Button>
            {user ? (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <User className="h-4 w-4" />
                  <span data-testid="text-username">{user.displayName || user.username}</span>
                  {isAdmin && (
                    <Badge
                      variant="default"
                      className="gap-1 text-[10px]"
                      data-testid="badge-admin"
                    >
                      <ShieldCheck className="h-3 w-3" /> Admin
                    </Badge>
                  )}
                </div>
                {showGuide && (
                  <Button variant="ghost" size="sm" onClick={() => setGuideOpen(true)} data-testid="button-help">
                    <CircleHelp className="h-4 w-4 mr-1" />
                    Ajuda
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setChangePasswordOpen(true)}
                  data-testid="button-change-password"
                >
                  <KeyRound className="h-4 w-4 mr-1" />
                  Trocar senha
                </Button>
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

          <div className="sm:hidden flex items-center gap-1">
            <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => navigate("/painel")} aria-label="Painel de metas" data-testid="link-dashboard-mobile">
              <BarChart3 className="h-5 w-5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-10 w-10" onClick={() => navigate("/financeiro")} aria-label="Situação financeira" data-testid="link-financeiro-mobile">
              <Landmark className="h-5 w-5" />
            </Button>
            {user ? (
              <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10"
                    data-testid="button-menu"
                  >
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-64">
                  <SheetHeader>
                    <SheetTitle className="text-left">Menu</SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-col gap-4 pt-4">
                    <div className="flex items-center gap-2 text-sm">
                      <User className="h-4 w-4 text-muted-foreground" />
                      <span data-testid="text-username-mobile">
                        {user.displayName || user.username}
                      </span>
                    </div>
                    {isAdmin && (
                      <Badge
                        variant="default"
                        className="gap-1 text-xs w-fit"
                        data-testid="badge-admin-mobile"
                      >
                        <ShieldCheck className="h-3 w-3" /> Admin
                      </Badge>
                    )}
                    {showGuide && (
                      <Button
                        variant="ghost"
                        className="w-full justify-start h-11"
                        onClick={() => { setMenuOpen(false); setGuideOpen(true); }}
                        data-testid="button-help-mobile"
                      >
                        <CircleHelp className="h-4 w-4 mr-2" />
                        Ajuda
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      className="w-full justify-start h-11"
                      onClick={() => {
                        setMenuOpen(false);
                        setChangePasswordOpen(true);
                      }}
                      data-testid="button-change-password-mobile"
                    >
                      <KeyRound className="h-4 w-4 mr-2" />
                      Trocar senha
                    </Button>
                    <Button
                      variant="secondary"
                      className="w-full justify-start h-11"
                      onClick={handleLogout}
                      data-testid="button-logout-mobile"
                    >
                      <LogOut className="h-4 w-4 mr-2" />
                      Sair
                    </Button>
                  </div>
                </SheetContent>
              </Sheet>
            ) : (
              <Button
                variant="default"
                size="sm"
                className="h-10 px-3"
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
      <FillGuide open={guideOpen} onOpenChange={setGuideOpen} />
      <ChangePasswordModal
        open={changePasswordOpen || (Boolean(user) && mustChangePassword)}
        onOpenChange={setChangePasswordOpen}
        forced={Boolean(user) && mustChangePassword}
      />
    </>
  );
}
