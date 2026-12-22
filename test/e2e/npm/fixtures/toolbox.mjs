import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const toolbox = "@intloom-fixture/notes";
export function writeToolbox(dir, revision = 1) {
  writeFileSync(
    join(dir, "loom.yaml"),
    `loomProtocol: "0.8"
name: Notes
usage: project
entries:
  read: ./main.ts#read
  save:
    name: Save note
    description: Remember the latest note and deliver it.
    entry: ./main.ts#save
    output:
      note: { type: markdown, path: note.md }
  query: ./query.ts
  approve: ./main.ts#approve
`,
  );
  writeFileSync(
    join(dir, "main.ts"),
    `
import { ask, code, entry, workflow, loomInputSchema } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const save = entry({
  inputSchema: z.strictObject({note:z.string().trim().min(1)}),
  inputDescription:{fields:{note:{label:"New note"}}},
  fromEntryInput: ({note})=>note,
  exec:code({async fn(note:string,c){
    await c.storage.set("latest", {note}, {scope:"loom"});
    await c.fs.write({path:"note.md",content:note,deliver:true});
    return c.entryId;
  }}),
  toEntryOutput:(id,input)=>[id,input.note],
});
export const read = code({async fn(_,c) {
  const value=await c.storage.get("latest",{scope:"loom"});
  if(value!==undefined) await c.storage.set("record",value);
  return [c.entryId,value??null,${revision}];
}});
export const approve = workflow({inputSchema:loomInputSchema,outputSchema:z.tuple([z.string(),z.string(),z.number()])})
  .step("review",ask({mode:"text",question:"Initials?",schema:z.string().min(2).toUpperCase()}),
    {output:answer=>answer.value})
  .step("finish",code({fn(input:string,c){
    return [c.entryId,input,${revision}] as const;
  }})).build();
`,
  );
  writeFileSync(
    join(dir, "query.ts"),
    `
import { agent } from "@intloom/loom-sdk";
export default agent({instructions:({entryId})=>"Selected "+entryId, modelPurpose:"reasoning"});
`,
  );
}
