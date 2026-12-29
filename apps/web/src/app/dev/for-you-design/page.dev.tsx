import { notFound } from 'next/navigation';
import { ForYouDesign } from './for-you-design';

export default function ForYouDesignPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <ForYouDesign />;
}
