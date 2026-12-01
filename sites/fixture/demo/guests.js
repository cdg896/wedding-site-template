// Example guests for local tests (not real guest data). Called with the mock's row() helper.
module.exports = (row) => {
const ALL = ["Welcome Dinner 10/20/2027", "Boat Day 10/21/2027", "Ceremony and Reception 10/22/2027"];
return [
  row("g1", "Jordan Rivera", { plusOne: true, invited: ALL, note: "We can't wait to have you in Vela." }),
  row("g2", "Sam Morgan", { household: "Morgan", invited: [...ALL, "Rehearsal Dinner 10/21/2027", "Bach Party 10/16–10/21/2027"], note: "You're joining us for the rehearsal dinner too.", bach: { card: "https://pay.example.com/sam", paid: 500, room: "Ocean room", girls: ["Guest"], note: "Spa day is on us." } }),
  row("g3", "Alex Morgan", { household: "morgan ", invited: [...ALL, "Rehearsal Dinner 10/21/2027"], bach: { guys: ["Guest"] } }),
  row("g4", "José Pérez Jr.", { invited: [...ALL, "Golf 10/20/2027"] }),
  row("g5", "Ross Smith", { household: "Ross & Lu", plusOne: true, invited: [...ALL, "Bach Party 10/16–10/21/2027"], plusName: "Lu Jones", roomCovered: true, bach: { guys: ["Guest"], girls: ["Plus One"], perPerson: 1000 } }),
  row("g6", "Nora Ellis", { plusOne: true, plusName: "Theo Marsh Jr.", invited: [...ALL, "Bach Party 10/16–10/21/2027", "Bridal Shower 10/20/2027"], bach: { override: 0 } }),
  row("g7", "Tess Tbd", { plusOne: true, plusName: "Theo Tbd", invited: [...ALL, "Bach Party 10/16–10/21/2027"], bach: { girls: ["Guest"], tbd: true } }),
];
};
