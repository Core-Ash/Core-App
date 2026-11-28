import { useQuery } from "@tanstack/react-query";
import { useOptionalAppData } from "@/app/app-data-context";
import { record, avatarUrl } from "@/lib/api/contracts";
function LoadedProfileBanner({ userId, className }: { userId: string; className: string }) {
  const data = useOptionalAppData();
  const banner = useQuery({ queryKey: ["profile-media", userId], queryFn: async ({ signal }) => {
    const response = record(await data!.api.get(`/media/profiles/${userId}`, { signal }));
    return response.banner_url === null ? null : avatarUrl(response.banner_url);
  }, enabled: Boolean(data?.ready), staleTime: 30_000, retry: false });
  return <div className={className} aria-hidden="true">{banner.data && <img src={banner.data} alt="" className="size-full object-cover" />}</div>;
}

export function ProfileBanner(props: { userId: string; className: string }) {
 const data = useOptionalAppData();
 return data?.ready ? <LoadedProfileBanner {...props} /> : <div className={props.className} aria-hidden="true" />;
}
