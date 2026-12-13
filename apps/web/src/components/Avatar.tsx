import type { User } from "@flowboard/shared";
import { initials } from "../lib/format";

const SIZES = { xs: "h-5 w-5 text-[9px]", sm: "h-7 w-7 text-[11px]", md: "h-9 w-9 text-xs" };

export function Avatar({
  user,
  size = "sm",
  ring,
}: {
  user: User;
  size?: keyof typeof SIZES;
  ring?: boolean;
}) {
  return (
    <span
      title={user.name}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${SIZES[size]} ${
        ring ? "ring-2 ring-white" : ""
      }`}
      style={{ backgroundColor: user.color }}
    >
      {initials(user.name)}
    </span>
  );
}

export function AvatarStack({
  users,
  max = 4,
  size = "sm",
}: {
  users: User[];
  max?: number;
  size?: keyof typeof SIZES;
}) {
  const shown = users.slice(0, max);
  return (
    <div className="flex -space-x-2">
      {shown.map((u) => (
        <Avatar key={u.id} user={u} size={size} ring />
      ))}
      {users.length > max && (
        <span
          className={`inline-flex items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-600 ring-2 ring-white ${SIZES[size]}`}
        >
          +{users.length - max}
        </span>
      )}
    </div>
  );
}
