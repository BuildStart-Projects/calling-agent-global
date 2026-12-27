import { useParams } from "react-router-dom";
import { VoiceEditor } from "@/features/setup/VoiceEditor";

export default function VoiceStep() {
  const { id = "" } = useParams();
  return <VoiceEditor agentId={id} inSetup />;
}
