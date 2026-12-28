import { test } from "node:test";
import assert from "node:assert/strict";
import { guess } from "../src/guess.js";

test("the page notices when somebody types another language", () => {
  const say = { vi: "toi khong biet noi gi voi em ca", cs: "dekuji, uvidime se zitra vecer, protoze dnes uz nemam cas", pl: "dziekuje, zadzwonie pozniej, bo teraz nie mam czasu",
    hu: "nem tudom, hogy hol van a kulcsom, de majd megkeresem", ro: "nu stiu ce sa fac, dar ne vedem maine la mine acasa", tr: "bugun hava cok guzel ama yarin ne olacak bilmiyorum", es: "manana no puedo ir porque tengo que trabajar",
    fr: "je ne sais pas ou il est mais je pense que ca va aller", pt: "eu nao sei o que voce quer dizer com isso", en: "what is this and how does it work" };
  for (const [lang, text] of Object.entries(say)) {
    const g = guess(text);
    assert.equal(g.lang, lang, text);
    assert.ok(g.lead >= 14, `${text}: ${g.lead}`);
  }
  assert.equal(guess("zzz qqq"), null);
  assert.equal(guess("dekuji, uvidime se zitra vecer", ["cs", "xx"]).lang, "cs");      // a language that is not in the table never wins
});
