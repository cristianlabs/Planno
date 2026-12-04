import { clsx } from "clsx";
import litto from "@/assets/litto.png";
import littoBranca from "@/assets/litto-branca.png";
import logo from "@/assets/logo.png";
import logoBranca from "@/assets/logo-branca.png";

/** Logo da Litto, preta no tema claro e branca no escuro. O slogan só é legível em tamanho grande. */
export function Logo({ slogan = false, className }: { slogan?: boolean; className?: string }) {
    const [light, dark] = slogan ? [logo, logoBranca] : [litto, littoBranca];
    return (
        <picture>
            <source srcSet={dark.src} media="(prefers-color-scheme: dark)" />
            <img src={light.src} width={light.width} height={light.height} alt="Litto" className={clsx("w-auto", className)} />
        </picture>
    );
}
