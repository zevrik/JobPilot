import { NextResponse } from "next/server";

import { exportUserData } from "@/server/account";
import { handleApiError } from "@/server/api-response";
import { requireUser } from "@/server/auth";

/** Download everything stored for the signed-in user as a JSON file. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const data = await exportUserData(user);
    const day = data.exportedAt.slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="jobpilot-data-${day}.json"`,
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to export your data");
  }
}
