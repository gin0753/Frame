import { notFound } from 'next/navigation';
import { CatalogDesign } from '../cinema-design/catalog-design';

export default async function SearchDesignPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <CatalogDesign kind="search" params={await searchParams} />;
}
