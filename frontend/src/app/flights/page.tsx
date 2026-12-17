import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { FlightsListClient } from "@/components/flights-list-client";
import { fetchCurrentUser } from "@/lib/backend";

export const metadata = {
  title: "Flights | Shelter",
};

export default async function FlightsPage() {
  const requestHeaders = await headers();
  const cookieHeader = requestHeaders.get("cookie") ?? "";
  const user = await fetchCurrentUser(cookieHeader);

  if (!user) redirect("/login?next=/flights");

  return (
    <main className="flex min-h-dvh w-full flex-col items-center p-6">
      <FlightsListClient readOnly={user.role === "viewer"} />
    </main>
  );
}
