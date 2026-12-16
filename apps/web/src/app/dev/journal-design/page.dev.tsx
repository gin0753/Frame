import { notFound } from 'next/navigation';
import { JournalDesign } from './journal-design';

export default function JournalDesignPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <JournalDesign />;
}
