import { notFound } from 'next/navigation';
import { HomeUnavailableLab } from './unavailable-lab';

export default function HomeUnavailablePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <HomeUnavailableLab />;
}
