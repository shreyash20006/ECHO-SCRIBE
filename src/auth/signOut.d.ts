type AuthClient = { signOut: () => Promise<{ error: Error | null }> };
type NavigateToHome = (path: string, options: { replace: boolean }) => void;

export function signOutAndRedirect(authClient: AuthClient | null, navigate: NavigateToHome): Promise<void>;
