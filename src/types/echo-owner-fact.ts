export interface EchoOwnerFact {
  id: string
  topicKey: string
  fact: string
  category: 'identity' | 'preference' | 'role' | 'relationship' | 'goal' | 'habit' | string
  status: 'pending' | 'confirmed' | 'rejected'
  evidence: { recordingId: string; startSec: number; quote: string }
  createdAt: string
  confirmedAt?: string
  supersedesId?: string
}
