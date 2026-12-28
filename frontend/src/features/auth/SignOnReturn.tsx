import { Navigate, useSearchParams } from "react-router";
import { safeReturnPath } from "@/lib/returnPath";

/** `/sign-on?to=…`: where the sign-on in front sends the browser back to. Goes on to `to`. */
export default function SignOnReturn() {
  const [params] = useSearchParams();
  return <Navigate to={safeReturnPath(params.get("to")) ?? "/"} replace />;
}
