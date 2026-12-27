import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Download, Images } from "lucide-react";
import { useEffect, useState } from "react";

import { Frame, needsSignIn, SignIn } from "~/components/content.tsx";
import { Button, ButtonLink, Empty, Leaving, Loading, Modal, problemText, Tag } from "~/components/ui.tsx";
import { getPortal } from "~/server/portal.ts";
import { getAlbums } from "~/server/shoots.ts";

/**
 * A client's photos from their shoots: every one, to look through and download, as the photographer delivered them.
 * It is theirs to take from, not to choose from: which photos go on the site is our work.
 */
export const Route = createFileRoute("/portal/$token_/photos")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow, noarchive" }] }),
  component: PhotosPage,
});

type Albums = Awaited<ReturnType<typeof getAlbums>>;
type Album = Albums["albums"][number];
type Photo = Album["photos"][number];

const megabytes = (bytes: number) =>
  bytes >= 1_073_741_824
    ? `${(bytes / 1_073_741_824).toFixed(1)} GB`
    : `${Math.max(Math.round(bytes / 1_048_576), 1)} MB`;
const dayWords = (day: string | null) =>
  day
    ? new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
    : "";

function PhotosPage() {
  const { token } = Route.useParams();
  const q = useQuery({ queryKey: ["albums", token], queryFn: () => getAlbums({ data: { token } }), retry: false });
  const needs = q.isError && needsSignIn(q.error);
  const page = useQuery({
    queryKey: ["portal", token],
    queryFn: () => getPortal({ data: { token } }),
    enabled: needs,
    staleTime: Infinity,
  });
  const [looking, setLooking] = useState<{ album: Album; at: number }>();
  if (!q.data && needs)
    return page.data ? <SignIn token={token} name={page.data.name} studio={page.data.studio} /> : <Loading />;
  if (q.isError) return <Empty title="This page is not available">{problemText(q.error)}</Empty>;
  if (!q.data) return <Loading />;
  const a = q.data;
  const src = (photo: Photo, size: 480 | 1600 | "original") => `/portal/${token}/photos/${photo.id}/${size}`;
  return (
    <Frame token={token} back={{ to: "/portal/$token", label: "Your page" }} title={a.company} wide>
      <main className="mx-auto max-w-[92rem] px-4 py-6">
        {a.albums.length === 0 ? (
          <Empty icon={<Images />} title="No photos here yet">
            When the photos from your shoot are ready, they will be on this page.
          </Empty>
        ) : (
          <div className="space-y-12">
            {a.albums.map((album) => {
              const total = album.photos.reduce((sum, photo) => sum + photo.bytes, 0);
              return (
                <section key={album.id}>
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-serif text-2xl tracking-tight">{album.title}</h2>
                      <p className="mt-1 text-sm text-muted">
                        {[
                          dayWords(album.day),
                          album.photographer && `Photographed by ${album.photographer}`,
                          `${album.photos.length} photos`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <ButtonLink look="primary" icon={<Download />} href={`/portal/${token}/photos/${album.id}.zip`}>
                      Download all ({megabytes(total)})
                    </ButtonLink>
                  </div>
                  {a.asStudio && !album.sharedAt && (
                    <p className="mb-3 rounded-lg bg-amber-bg px-3 py-2 text-sm text-amber-fg">
                      Only you can see this album. It is not shared with the client yet.
                    </p>
                  )}
                  <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {album.photos.map((photo, at) => (
                      <li key={photo.id} className="relative">
                        <button
                          type="button"
                          aria-label={`Open ${photo.name}`}
                          onClick={() => setLooking({ album, at })}
                          className="block aspect-[4/3] w-full overflow-hidden rounded-lg bg-raised"
                        >
                          <img src={src(photo, 480)} alt="" loading="lazy" className="size-full object-cover" />
                        </button>
                        {photo.onSite && (
                          <span className="pointer-events-none absolute top-1.5 left-1.5">
                            <Tag tone="green">On your site</Tag>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            <p className="max-w-prose text-sm leading-relaxed text-muted">
              These photos are yours to use anywhere: social media, print, other websites. The download holds each file
              at full size, exactly as the photographer delivered it.
            </p>
          </div>
        )}
      </main>
      <Leaving>
        {looking && (
          <Look
            photo={looking.album.photos[looking.at]!}
            place={`${looking.at + 1} of ${looking.album.photos.length}`}
            src={src}
            onClose={() => setLooking(undefined)}
            onStep={(by) =>
              setLooking({
                album: looking.album,
                at: (looking.at + by + looking.album.photos.length) % looking.album.photos.length,
              })
            }
          />
        )}
      </Leaving>
    </Frame>
  );
}

function Look({
  photo,
  place,
  src,
  onClose,
  onStep,
}: {
  photo: Photo;
  place: string;
  src: (photo: Photo, size: 480 | 1600 | "original") => string;
  onClose: () => void;
  onStep: (by: number) => void;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") onStep(1);
      else if (e.key === "ArrowLeft") onStep(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <Modal
      open
      wide="full"
      onClose={onClose}
      title={photo.name}
      footer={
        <>
          <span className="mr-auto text-xs text-muted">
            {place} · {photo.width} × {photo.height}
          </span>
          <Button look="ghost" aria-label="Previous photo" icon={<ArrowLeft />} onClick={() => onStep(-1)} />
          <Button look="ghost" aria-label="Next photo" icon={<ArrowRight />} onClick={() => onStep(1)} />
          <ButtonLink look="primary" icon={<Download />} href={src(photo, "original")}>
            Download ({megabytes(photo.bytes)})
          </ButtonLink>
        </>
      }
    >
      <div className="grid min-h-[40vh] place-items-center rounded-lg bg-sunken">
        <img
          key={photo.id}
          src={src(photo, 1600)}
          alt={photo.name}
          className="max-h-[72vh] max-w-full object-contain"
        />
      </div>
    </Modal>
  );
}
