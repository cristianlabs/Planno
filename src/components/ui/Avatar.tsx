import { clsx } from "clsx";

interface AvatarProps {
    name: string;
    src?: string | null;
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

export function Avatar({ name, src, size = "md", className }: AvatarProps) {
    const sizeClass = { sm: "h-6 w-6 text-xs", md: "h-8 w-8 text-sm", lg: "h-10 w-10 text-base" }[size];

    if (src) {
        return (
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
                "inline-flex items-center justify-center rounded-full bg-blue-600 font-semibold text-white",
                sizeClass,
                className
            )}
        >
            {initials(name)}
        </span>
    );
}
