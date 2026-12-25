export interface SyllabusSubject {
  code?: string;
  name: string;
  semester: number;
  university: 'RTMNU' | 'DBATU' | 'RTMNU & DBATU' | 'MUHS / INC';
  courseSlug: 'bpharm' | 'btech' | 'bsc-nursing' | 'bpt';
  streamSlug: 'pharmacy' | 'engineering' | 'medical';
}

export const LIBRARY_SYLLABI: SyllabusSubject[] = [
  // =========================================================================
  // PHARMACY — B.Pharm (PCI CBCS Syllabus followed by both RTMNU & DBATU)
  // =========================================================================
  // Sem 1
  { code: 'BP101T', name: 'Human Anatomy and Physiology I', semester: 1, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP102T', name: 'Pharmaceutical Analysis I', semester: 1, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP103T', name: 'Pharmaceutics I', semester: 1, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP104T', name: 'Pharmaceutical Inorganic Chemistry', semester: 1, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP105T', name: 'Communication Skills', semester: 1, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP106RMT/RBT', name: 'Remedial Mathematics / Remedial Biology', semester: 1, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 2
  { code: 'BP201T', name: 'Human Anatomy and Physiology II', semester: 2, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP202T', name: 'Pharmaceutical Organic Chemistry I', semester: 2, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP203T', name: 'Biochemistry', semester: 2, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP204T', name: 'Pathophysiology', semester: 2, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP205T', name: 'Computer Applications in Pharmacy', semester: 2, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP206T', name: 'Environmental Sciences', semester: 2, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 3
  { code: 'BP301T', name: 'Pharmaceutical Organic Chemistry II', semester: 3, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP302T', name: 'Physical Pharmaceutics I', semester: 3, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP303T', name: 'Pharmaceutical Microbiology', semester: 3, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP304T', name: 'Pharmaceutical Engineering', semester: 3, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 4
  { code: 'BP401T', name: 'Pharmaceutical Organic Chemistry III', semester: 4, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP402T', name: 'Medicinal Chemistry I', semester: 4, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP403T', name: 'Physical Pharmaceutics II', semester: 4, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP404T', name: 'Pharmacology I', semester: 4, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP405T', name: 'Pharmacognosy and Phytochemistry I', semester: 4, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 5
  { code: 'BP501T', name: 'Medicinal Chemistry II', semester: 5, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP502T', name: 'Industrial Pharmacy I', semester: 5, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP503T', name: 'Pharmacology II', semester: 5, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP504T', name: 'Pharmacognosy and Phytochemistry II', semester: 5, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP505T', name: 'Pharmaceutical Jurisprudence', semester: 5, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 6
  { code: 'BP601T', name: 'Medicinal Chemistry III', semester: 6, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP602T', name: 'Pharmacology III', semester: 6, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP603T', name: 'Herbal Drug Technology', semester: 6, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP604T', name: 'Biopharmaceutics and Pharmacokinetics', semester: 6, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP605T', name: 'Pharmaceutical Biotechnology', semester: 6, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP606T', name: 'Quality Assurance', semester: 6, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 7
  { code: 'BP701T', name: 'Instrumental Methods of Analysis', semester: 7, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP702T', name: 'Industrial Pharmacy II', semester: 7, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP703T', name: 'Pharmacy Practice', semester: 7, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP704T', name: 'Novel Drug Delivery Systems (NDDS)', semester: 7, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  // Sem 8
  { code: 'BP801T', name: 'Biostatistics and Research Methodology', semester: 8, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP802T', name: 'Social and Preventive Pharmacy', semester: 8, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP803ET', name: 'Pharma Marketing Management / Elective', semester: 8, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },
  { code: 'BP813PW', name: 'Project Work & Viva', semester: 8, university: 'RTMNU & DBATU', courseSlug: 'bpharm', streamSlug: 'pharmacy' },

  // =========================================================================
  // ENGINEERING — RTMNU B.Tech (CSE / Common First Year)
  // =========================================================================
  // Sem 1
  { code: 'BSE1-1T', name: 'Mathematics-I', semester: 1, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE1-2T', name: 'Applied Physics', semester: 1, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE1-3T', name: 'Energy and Environment', semester: 1, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE1-4T', name: 'Communication Skills', semester: 1, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE1-5T', name: 'Engineering Graphics', semester: 1, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE1-6T', name: 'Basics of Civil & Mechanical Engineering', semester: 1, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 2
  { code: 'BSE2-1T', name: 'Mathematics-II', semester: 2, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE2-2T', name: 'Advanced Engineering Materials', semester: 2, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE2-3T', name: 'Applied Chemistry', semester: 2, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE2-4T', name: 'Computational Skills (Programming)', semester: 2, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE2-6T', name: 'Basics of Electrical Engineering', semester: 2, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { code: 'BSE2-7T', name: 'Engineering Mechanics', semester: 2, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 3
  { name: 'Applied Mathematics-III', semester: 3, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Object-Oriented Programming with Java', semester: 3, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Operating Systems', semester: 3, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Computer Architecture & Digital Systems', semester: 3, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Ethics in IT & Universal Human Values', semester: 3, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 4
  { name: 'Data Structures and Algorithms', semester: 4, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Database Management Systems (DBMS)', semester: 4, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Artificial Intelligence', semester: 4, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Technical Report Writing', semester: 4, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Economics and Entrepreneurship', semester: 4, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 5
  { name: 'Design and Analysis of Algorithms (DAA)', semester: 5, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Software Engineering & Project Management', semester: 5, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Theory of Computation (TOC)', semester: 5, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Web Technology / Software Lab', semester: 5, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 6
  { name: 'Compiler Design', semester: 6, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Machine Learning / Data Science', semester: 6, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Internet of Things (IoT)', semester: 6, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Intellectual Property Rights (IPR)', semester: 6, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 7
  { name: 'Cryptography & Network Security', semester: 7, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Deep Learning / Big Data Analytics', semester: 7, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Research Methodology', semester: 7, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Major Project (Phase-I)', semester: 7, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 8
  { name: 'Industry Internship / Capstone Project (Phase-II)', semester: 8, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Reinforcement Learning / Social Networks', semester: 8, university: 'RTMNU', courseSlug: 'btech', streamSlug: 'engineering' },

  // =========================================================================
  // ENGINEERING — DBATU B.Tech (Computer Engineering / NEP Scheme)
  // =========================================================================
  // Sem 1
  { name: 'Engineering Mathematics-I', semester: 1, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Engineering Physics', semester: 1, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Digital Electronics', semester: 1, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'C Programming', semester: 1, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Set Theory and Logic', semester: 1, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Environmental Sciences & Engineering', semester: 1, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 2
  { name: 'Engineering Mathematics-II', semester: 2, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Statistics and Probability', semester: 2, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Engineering Chemistry', semester: 2, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Basic Electrical / Electronics Engineering', semester: 2, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Python / Web Programming', semester: 2, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 3
  { name: 'Engineering Mathematics-III', semester: 3, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Data Structures', semester: 3, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Discrete Mathematics', semester: 3, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Object-Oriented Programming (C++ / Java)', semester: 3, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Digital Electronics & Microprocessors', semester: 3, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 4
  { name: 'Computer Organization and Architecture', semester: 4, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Operating Systems', semester: 4, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Database Management Systems (DBMS)', semester: 4, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Design and Analysis of Algorithms (DAA)', semester: 4, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 5
  { name: 'Theory of Computation', semester: 5, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Computer Networks', semester: 5, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Web Technology / Full Stack Development', semester: 5, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Mini Project & Internship Assessment', semester: 5, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 6
  { name: 'Compiler Design', semester: 6, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Data Communication & Computer Networks', semester: 6, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Software Engineering', semester: 6, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Internet of Things / Big Data Analytics', semester: 6, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 7
  { name: 'Artificial Intelligence / Machine Learning', semester: 7, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Cloud Computing / Information Security', semester: 7, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Major Project Phase-I', semester: 7, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  // Sem 8
  { name: 'Distributed Systems / Emerging Elective', semester: 8, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },
  { name: 'Major Project Phase-II / Industry Internship', semester: 8, university: 'DBATU', courseSlug: 'btech', streamSlug: 'engineering' },

  // =========================================================================
  // MEDICAL & ALLIED HEALTH — B.Sc. Nursing & BPT (MUHS / INC)
  // =========================================================================
  { name: 'Applied Anatomy', semester: 1, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Applied Physiology', semester: 1, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Applied Sociology & Psychology', semester: 1, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Nursing Foundations I', semester: 1, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Applied Biochemistry', semester: 2, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Applied Nutrition and Dietetics', semester: 2, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Nursing Foundations II', semester: 2, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Applied Microbiology & Infection Control', semester: 3, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Pharmacology I & Pathology I', semester: 3, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Adult Health Nursing I', semester: 3, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Pharmacology II & Pathology II', semester: 4, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Adult Health Nursing II', semester: 4, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },
  { name: 'Mental Health Nursing I', semester: 4, university: 'MUHS / INC', courseSlug: 'bsc-nursing', streamSlug: 'medical' },

  { name: 'Human Anatomy & Physiology (BPT Year 1)', semester: 1, university: 'MUHS / INC', courseSlug: 'bpt', streamSlug: 'medical' },
  { name: 'Biochemistry (BPT Year 1)', semester: 1, university: 'MUHS / INC', courseSlug: 'bpt', streamSlug: 'medical' },
  { name: 'Fundamentals of Exercise Therapy & Electrotherapy', semester: 2, university: 'MUHS / INC', courseSlug: 'bpt', streamSlug: 'medical' },
  { name: 'Pathology, Microbiology & Pharmacology (BPT Year 2)', semester: 3, university: 'MUHS / INC', courseSlug: 'bpt', streamSlug: 'medical' },
  { name: 'Biomechanics & Kinesiology (BPT Year 2)', semester: 4, university: 'MUHS / INC', courseSlug: 'bpt', streamSlug: 'medical' },
];
