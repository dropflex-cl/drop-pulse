"use client";

import { createClient } from "@/lib/supabase/client";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useRouter } from "next/navigation";

export function LogoutButton({ children = "Logout", size, variant }: Pick<ButtonProps, "children" | "size" | "variant">) {
  const router = useRouter();

  const logout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/auth/login");
  };

  return <Button type="button" size={size} variant={variant} onClick={logout}>{children}</Button>;
}
