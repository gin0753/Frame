import { AuthShell } from '@/features/auth/auth-shell';

export default function AuthenticationLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <AuthShell />
      {children}
    </>
  );
}
