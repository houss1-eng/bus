import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export default function NotFoundPage() {
  return (
    <div className="grid min-h-[70dvh] place-items-center px-6 text-center">
      <div className="space-y-4">
        <p className="text-7xl">🚏</p>
        <h1 className="text-3xl font-extrabold tracking-tight">Wrong stop!</h1>
        <p className="mx-auto max-w-sm text-muted-foreground">The page you are looking for doesn't exist or has moved.</p>
        <Button asChild>
          <Link to="/">Back to my dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
