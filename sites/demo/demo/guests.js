// Made-up guests for the demo site. Sign in as any of these with the password "bougainvillea".
// The couple (Ava Laurent, Mateo Reyes) sign in with ADMIN_PASSWORD and see the Admin tab.
module.exports = (row) => {
  const MAIN = ["Welcome Dinner 5/13/2027", "Cenote Day 5/14/2027", "Ceremony and Reception 5/15/2027", "Farewell Brunch 5/16/2027"];
  const FAMILY = [...MAIN, "Rehearsal Dinner 5/14/2027"];
  const BACH = "Bach Weekend 5/10–5/13/2027";
  return [
    row("d1", "Ava Laurent", { plusOne: true, plusName: "Mateo Reyes", invited: [...FAMILY, BACH], bach: { override: 0 } }),
    row("d2", "Sophie Laurent", { household: "Laurent family", invited: FAMILY, note: "Mom, you're in the front row. Obviously." }),
    row("d3", "Daniel Laurent", { household: "Laurent family", invited: FAMILY }),
    row("d4", "Priya Shah", { plusOne: true, plusName: "Leo Park", invited: [...FAMILY, BACH], note: "Maid of honor duties start at the villa.", bach: { girls: ["Guest"], guys: ["Plus One"], room: "Ocean suite", paid: 900 } }),
    row("d5", "Marcus Bell", { invited: [...MAIN, BACH], bach: { guys: ["Guest"] } }),
    row("d6", "Hannah Cole", { plusOne: true, invited: MAIN }),
    row("d7", "Rosa Reyes", { household: "Reyes family", invited: FAMILY, roomCovered: true, note: "Your room at Azul is on us." }),
    row("d8", "Luis Reyes", { household: "Reyes family", invited: FAMILY, roomCovered: true }),
    row("d9", "Grace Kim", { invited: ["Ceremony and Reception 5/15/2027"] }),
  ];
};
