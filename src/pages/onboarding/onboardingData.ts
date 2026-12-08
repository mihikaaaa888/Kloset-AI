import { Briefcase, Camera, GraduationCap, Hourglass, Laptop, Rocket, type LucideIcon } from 'lucide-react'
import type { UserProfile } from '@/types'

// Saved as the label text on profile.occupation, which the stylist reads as-is.
export const occupationOptions: { label: string; icon: LucideIcon }[] = [
  { label: 'Student', icon: GraduationCap },
  { label: 'Working', icon: Briefcase },
  { label: 'Freelancer', icon: Laptop },
  { label: 'Creator', icon: Camera },
  { label: 'Founder', icon: Rocket },
  { label: 'Taking a break', icon: Hourglass },
]

export const genderStyleOptions: { value: NonNullable<UserProfile['genderStylePreference']>; label: string }[] = [
  { value: 'feminine', label: 'Women’s' },
  { value: 'masculine', label: 'Men’s' },
  { value: 'androgynous', label: 'Both' },
]
