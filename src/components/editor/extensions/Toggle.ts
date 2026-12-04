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
      open: { default: false },
    };
  },

  parseHTML() {
    return [{ tag: "details[data-type=toggle]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["details", mergeAttributes(HTMLAttributes, { "data-type": "toggle" }), 0];
  },

  addCommands() {
    return {
      setToggle:
        () =>
        ({ commands }: CommandProps) => {
          return commands.insertContent({
            type: this.name,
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
