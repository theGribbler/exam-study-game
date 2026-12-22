// Service Duel: the player sorts scenario cards between two services, one card at a time. The
// answer is committed after the last card. Keys: 1 or Left arrow for the left side, 2 or
// Right arrow for the right side.

import { h } from "../dom.js";

export function render(item, { commit }) {
  const sorts = [];
  const counter = h("p", { class: "muted" });
  const card = h("div", { class: "card" });
  const left = h("ul", { class: "sorted" });
  const right = h("ul", { class: "sorted" });

  const sort = (side) => {
    if (sorts.length >= item.cards.length) return;
    const text = item.cards[sorts.length].text;
    sorts.push(side);
    (side === "left" ? left : right).append(h("li", {}, text));
    if (sorts.length === item.cards.length) {
      card.replaceChildren(h("span", { class: "muted" }, "All cards sorted."));
      counter.textContent = "";
      commit({ sorts: [...sorts] });
    } else show();
  };

  const show = () => {
    counter.textContent = `Card ${sorts.length + 1} of ${item.cards.length}`;
    card.replaceChildren(item.cards[sorts.length].text);
  };
  show();

  const element = h("div", { class: "round" },
    h("p", { class: "stem" }, item.stem),
    h("fieldset", {},
      h("legend", {}, `${item.duel.left} or ${item.duel.right}?`),
      counter,
      card,
      h("div", { class: "duel-buttons" },
        h("button", { type: "button", class: "option", onclick: () => sort("left") },
          h("span", { class: "key" }, "1"), `← ${item.duel.left}`),
        h("button", { type: "button", class: "option", onclick: () => sort("right") },
          h("span", { class: "key" }, "2"), `${item.duel.right} →`),
      ),
    ),
    h("div", { class: "columns" },
      h("div", {}, h("h3", {}, item.duel.left), left),
      h("div", {}, h("h3", {}, item.duel.right), right),
    ),
  );

  return {
    element,
    onKey(event) {
      if (event.key === "1" || event.key === "ArrowLeft") sort("left");
      else if (event.key === "2" || event.key === "ArrowRight") sort("right");
    },
  };
}
