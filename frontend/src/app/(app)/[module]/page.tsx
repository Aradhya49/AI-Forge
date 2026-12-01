import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { getNavItemBySlug, placeholderModules } from "@/lib/navigation";

export const dynamicParams = false;

export function generateStaticParams() {
  return placeholderModules.map((entry) => ({ module: entry.slug }));
}

export function generateMetadata({ params }: { params: { module: string } }): Metadata {
  return { title: getNavItemBySlug(params.module)?.title ?? "Module" };
}

export default function ModulePage({ params }: { params: { module: string } }) {
  const entry = getNavItemBySlug(params.module);
  if (!entry || entry.implemented) notFound();
  return <ModulePlaceholder item={entry} />;
}
