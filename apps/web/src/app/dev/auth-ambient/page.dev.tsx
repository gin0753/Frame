import { notFound } from 'next/navigation';
import { AuthAmbientLab } from './auth-ambient-lab';
export default function AuthAmbientPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <AuthAmbientLab />;
}
