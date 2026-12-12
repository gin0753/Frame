import { notFound } from 'next/navigation';
import { CatalogDesign } from '../cinema-design/catalog-design';

export default async function DiscoverDesignPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <CatalogDesign kind="discover" params={await searchParams} />;
}
