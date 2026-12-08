import { Compass } from 'lucide-react';
import { ButtonLink, EmptyState } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
      <EmptyState icon={<Compass className="size-5" />} title="Page not found" action={<ButtonLink href="/" variant="primary">Go home</ButtonLink>}>
        The page you’re looking for doesn’t exist.
      </EmptyState>
    </div>
  );
}
