import { clsx } from "clsx";
import { isAppImage } from "@/lib/attachments";

/** Cores que a pessoa pode escolher no Perfil para o círculo com a inicial. */
export const AVATAR_COLORS = {
    blue: "bg-blue-600",
    purple: "bg-purple-600",
    green: "bg-green-600",
    red: "bg-red-500",
    orange: "bg-orange-500",
    pink: "bg-pink-600",
    teal: "bg-teal-600",
    indigo: "bg-indigo-600",
} as const;

export type AvatarColor = keyof typeof AVATAR_COLORS;

export const avatarColorClass = (color?: string | null) =>
    AVATAR_COLORS[color as AvatarColor] ?? AVATAR_COLORS.blue;

interface AvatarProps {
    name: string;
    src?: string | null;
    color?: string | null;
    size?: "sm" | "md" | "lg";
    className?: string;
}

function initials(name: string) {
    return name
        .split(" ")
        .slice(0, 2)
        .map((n) => n[0])
        .join("")
        .toUpperCase();
}

export function Avatar({ name, src, color, size = "md", className }: AvatarProps) {
    const sizeClass = { sm: "h-6 w-6 text-xs", md: "h-8 w-8 text-sm", lg: "h-10 w-10 text-base" }[size];

    // Endereços de fora salvos antes desta conferência viram a inicial.
    if (src && isAppImage(src)) {
        return (
            // O next/image buscaria a foto pelo servidor, sem o login da pessoa, e o anexo exige login.
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={src}
                alt={name}
                className={clsx("rounded-full object-cover", sizeClass, className)}
            />
        );
    }

    return (
        <span
            className={clsx(
                "inline-flex items-center justify-center rounded-full font-semibold text-white",
                avatarColorClass(color),
                sizeClass,
                className
            )}
        >
            {initials(name)}
        </span>
    );
}
