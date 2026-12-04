import { NextResponse } from "next/server";
import { z } from "zod";

import { deleteAccount } from "@/server/account";
import { handleApiError, jsonError, parseBody } from "@/server/api-response";
import { AuthError, requireUser } from "@/server/auth";

// Typed confirmation guards against an accidental or scripted call deleting an account.
const DeleteBodySchema = z.object({ confirm: z.literal("DELETE") });

/** Return the authenticated user's PostgreSQL profile record. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    return NextResponse.json({
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("INTERNAL_ERROR", "Failed to load user profile", 500);
  }
}

/** Permanently delete the signed-in user's account and all their data. Body: {"confirm": "DELETE"}. */
export async function DELETE(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    await parseBody(request, DeleteBodySchema);
    await deleteAccount(user);
    return NextResponse.json({ data: { deleted: true } });
  } catch (err) {
    return handleApiError(err, "Failed to delete your account");
  }
}
