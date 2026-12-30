import { createContext, useContext, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "./queryClient";
import { getQueryFn } from "./queryClient";
import { canEditAll, canSeeHistory, type AccountRole } from "@shared/schema";

interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: AccountRole;
  permissions: number[];
  mustChangePassword: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  canEdit: (objectiveId: number) => boolean;
  isAdmin: boolean;
  /** Vê o ciclo 2021–2025 e o histórico arquivado. */
  seesHistory: boolean;
  mustChangePassword: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  login: async () => {},
  logout: async () => {},
  canEdit: () => false,
  isAdmin: false,
  seesHistory: false,
  mustChangePassword: false,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { data: user, isLoading } = useQuery<AuthUser | null>({
    queryKey: ["/api/me"],
    queryFn: getQueryFn({ on401: "returnNull" }),
  });

  const loginMutation = useMutation({
    mutationFn: async ({
      username,
      password,
    }: {
      username: string;
      password: string;
    }) => {
      const res = await apiRequest("POST", "/api/auth/login", {
        username,
        password,
      });
      return res.json();
    },
    onSuccess: (account: AuthUser) => {
      queryClient.setQueryData(["/api/me"], account);
      // O servidor mostra os rascunhos só a quem entrou: tudo é lido de novo.
      queryClient.invalidateQueries();
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/auth/logout");
    },
    onSuccess: () => {
      queryClient.setQueryData(["/api/me"], null);
      queryClient.invalidateQueries();
    },
  });

  const login = useCallback(
    async (username: string, password: string) => {
      await loginMutation.mutateAsync({ username, password });
    },
    [loginMutation]
  );

  const logout = useCallback(async () => {
    await logoutMutation.mutateAsync();
  }, [logoutMutation]);

  const isAdmin = user?.role === "ADMIN";

  const canEdit = useCallback(
    (objectiveId: number) => {
      if (canEditAll(user?.role)) return true;
      if (user?.role === "VIEWER") return false;
      return user?.permissions?.includes(objectiveId) ?? false;
    },
    [user]
  );

  const mustChangePassword = user?.mustChangePassword ?? false;

  return (
    <AuthContext.Provider
      value={{ user: user ?? null, isLoading, login, logout, canEdit, isAdmin, seesHistory: canSeeHistory(user?.role), mustChangePassword }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
