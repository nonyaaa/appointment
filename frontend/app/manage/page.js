import { redirect } from "next/navigation";

// Managing a booking now needs an account. Old /manage links go to sign-in.
export default function ManagePage() {
  redirect("/account");
}
