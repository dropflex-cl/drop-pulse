import type { PreviewProps } from "./types";

export function CommunityPhotosPreview({ content, images }: PreviewProps) {
  const heading = (content as { heading?: string } | null)?.heading;
  const photos = images.photos ?? [];
  if (!heading || !photos.length) return null;
  return (
    <div className="df df-community-photos">
      <h2 className="df-heading">{heading}</h2>
      <ul className="df-community-photos__grid" role="list">
        {photos.map((photo, index) => (
          <li key={index}><img src={photo} alt="" loading="lazy" /></li>
        ))}
      </ul>
    </div>
  );
}
