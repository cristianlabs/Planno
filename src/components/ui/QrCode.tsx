import qrcode from "qrcode-generator";

/** QR code desenhado aqui mesmo: o conteúdo não passa por nenhum serviço de fora. O fundo é sempre branco, para a câmera ler. */
export function QrCode({ text, label }: { text: string; label: string }) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const size = qr.getModuleCount();
    let path = "";
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return (
        <svg viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label} shapeRendering="crispEdges" className="h-48 w-48 rounded-lg bg-white">
            <path d={path} fill="#000" />
        </svg>
    );
}
