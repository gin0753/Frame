import { notFound } from 'next/navigation';
import { HomepageDesign } from '../cinema-design/homepage-design';

export default function HomepageDesignPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <HomepageDesign />;
}
