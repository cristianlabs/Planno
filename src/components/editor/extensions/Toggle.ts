import { Node, mergeAttributes, type CommandProps } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    toggle: {
      setToggle: () => ReturnType;
    };
  }
}

export const ToggleSummary = Node.create({
  name: "toggleSummary",
  group: "block",
  content: "inline*",
  defining: true,

  parseHTML() {
    return [{ tag: "summary" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["summary", mergeAttributes(HTMLAttributes, { class: "toggle-summary" }), 0];
  },
});

export const Toggle = Node.create({
  name: "toggle",
  group: "block",
  content: "toggleSummary block+",
  defining: true,

  addAttributes() {
    return {
      open: {
        default: false,
        parseHTML: (el) => el.hasAttribute("open"),
        renderHTML: ({ open }) => (open ? { open: "" } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "details[data-type=toggle]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["details", mergeAttributes(HTMLAttributes, { "data-type": "toggle" }), 0];
  },

  // <details> nativo não abre e fecha direito dentro de uma área editável.
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node;
      const dom = document.createElement("div");
      const button = document.createElement("button");
      const content = document.createElement("div");
      dom.className = "toggle-block";
      button.type = "button";
      button.contentEditable = "false";
      button.textContent = "▸";
      button.setAttribute("aria-label", "Expandir ou recolher");
      content.className = "toggle-content";
      dom.append(button, content);

      const setOpen = (open: boolean) => {
        dom.dataset.open = String(open);
        button.setAttribute("aria-expanded", String(open));
      };
      setOpen(current.attrs.open);

      button.addEventListener("click", () => {
        const open = dom.dataset.open !== "true";
        const pos = getPos();
        if (!editor.isEditable || pos === undefined) return setOpen(open);
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, open }));
      });

      return {
        dom,
        contentDOM: content,
        update(updated) {
          if (updated.type !== current.type) return false;
          current = updated;
          setOpen(updated.attrs.open);
          return true;
        },
        ignoreMutation: (m) => m.type !== "selection" && !content.contains(m.target),
      };
    };
  },

  addCommands() {
    return {
      setToggle:
        () =>
        ({ commands }: CommandProps) => {
          return commands.insertContent({
            type: this.name,
            attrs: { open: true },
            content: [
              {
                type: "toggleSummary",
                content: [{ type: "text", text: "Clique para expandir" }],
              },
              { type: "paragraph", content: [] },
            ],
          });
        },
    };
  },
});
