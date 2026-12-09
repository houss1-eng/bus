import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { fileToAvatarDataUrl } from '@/lib/image';
import { UserAvatar } from './UserAvatar';

/** Avatar picker: crops & compresses the image in the browser and returns a data URL. */
export function ImageUpload({
  value,
  onChange,
  name,
  emoji,
  label = 'Upload photo',
}: {
  value: string;
  onChange: (dataUrl: string) => void;
  name: string;
  emoji?: string;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await fileToAvatarDataUrl(file));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="flex items-center gap-4">
      <UserAvatar name={name || '?'} src={value} emoji={emoji} className="size-16 text-base" />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} loading={busy}>
          <Camera /> {value ? 'Change photo' : label}
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
            <Trash2 /> Remove
          </Button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
    </div>
  );
}
