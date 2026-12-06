export async function signOutAndRedirect(authClient, navigate) {
  if (!authClient) throw new Error('Authentication is unavailable.');
  const { error } = await authClient.signOut();
  if (error) throw error;
  navigate('/', { replace: true });
}
