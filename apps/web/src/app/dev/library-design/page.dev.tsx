import { notFound } from 'next/navigation';
import { LibraryDesign } from './library-design';

export default function LibraryDesignPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <LibraryDesign />;
}
