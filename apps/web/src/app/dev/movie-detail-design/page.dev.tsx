import { notFound } from 'next/navigation';
import { MovieDetailDesign } from './movie-detail-design';

export default function MovieDetailDesignPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <MovieDetailDesign />;
}
